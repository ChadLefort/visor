#if DEBUG
  import AppKit
  import VisorKit

  extension BenchScript {
    private static let drawer = "conversation.drawer"

    func holdLineKeys() async throws -> BenchSample {
      try readTranscript()

      return try await hold("k", for: 1.5) + hold("j", for: 1.5)
    }

    func holdPageKeys() async throws -> BenchSample {
      try readTranscript()

      return try await hold("u", control: true, for: 1.5) + hold("d", control: true, for: 1.5)
    }

    private static let pagesPerSecond = 0.5 / keyRepeat

    func climb() async throws {
      try readTranscript()

      for _ in 0..<12 where try pagesBelow() < Self.pagesPerSecond {
        _ = try await hold("u", control: true, for: 0.5)
        try await rest(0.5)
      }

      let pages = try pagesBelow()

      guard pages >= Self.pagesPerSecond else {
        throw BenchFailure("The chat gave only \(Int(pages)) screens to scroll.")
      }
    }

    func holdPageDown() async throws -> BenchSample {
      let before = try pagesBelow()
      let sample = try await hold("d", control: true, for: 1)
      let travelled = try before - pagesBelow()

      guard travelled >= Self.pagesPerSecond / 2 else {
        throw BenchFailure("Ctrl+D moved the chat only \(Int(travelled)) screens.")
      }

      return sample
    }

    private func pagesBelow() throws -> Double {
      guard let list = BenchWindow.transcript(in: window) else { throw BenchFailure("No transcript to scroll.") }

      return (BenchWindow.room(list) - list.contentView.bounds.minY) / list.contentView.bounds.height
    }

    private func readTranscript() throws {
      guard let reader = window.contentView.flatMap(Self.reader), window.makeFirstResponder(reader) else {
        throw BenchFailure("No transcript takes Vim's reading keys.")
      }
    }

    private static func reader(under view: NSView) -> NSView? {
      if view is any VimReadingTarget { return view }

      return view.subviews.lazy.compactMap(reader).first
    }

    func toggleDrawer(on tab: ConversationTab) async throws -> BenchSample {
      let defaults = UserDefaults.standard

      defaults.set(tab.rawValue, forKey: ConversationTab.storageKey)
      try await rest(1)

      let hidden = try await frames.timed("", settle: 0.6, act: { defaults.set(false, forKey: Self.drawer) })
      let shown = try await frames.timed("", settle: 0.6, act: { defaults.set(true, forKey: Self.drawer) })

      defaults.removeObject(forKey: ConversationTab.storageKey)

      return hidden + shown
    }

    // oxlint-disable-next-line visor/comments -- a layout pass that never ends stops the display link, so only the bench's launch timeout ends the step
    /// Opens the newest commit from the History drawer of a chat with a checkout, then goes back. An update loop
    /// between the chat and the page it pushes freezes the app here, and the bench fails when its launch times out.
    func openCommit() async throws -> BenchSample {
      let defaults = UserDefaults.standard

      defaults.set(ConversationTab.history.rawValue, forKey: ConversationTab.storageKey)
      defaults.set(true, forKey: Self.drawer)
      defer { defaults.removeObject(forKey: ConversationTab.storageKey) }

      try await show([])
      app.showConversation("TEST-429")

      var commit: AnyObject?

      try await frames.until("The History drawer showed no commit.") { [window] in
        commit = BenchWindow.element("commit:", in: window)

        return commit != nil
      }

      let pane = PaneStore.shared.active
      let sample = try await frames.timed(
        "The commit didn't open.", settle: 0.6, until: { pane.values.pageHistory != nil },
        act: { _ = commit?.accessibilityPerformPress?() })

      pane.values.pageHistory?.back()
      try await frames.until("The commit didn't close.") { pane.values.pageHistory == nil }

      return sample
    }

    func backToChat(_ title: String) async throws -> BenchSample {
      let key = try await opened(title)

      try await show(Place.todos.path)
      try await rest(0.6)

      let sample = try await frames.timed(
        "\(title) didn't come back.", until: { [window] in BenchWindow.transcript(in: window) != nil },
        act: { app.show(app.routes(toConversation: key)) })

      try await open(title)

      return sample
    }
  }
#endif
