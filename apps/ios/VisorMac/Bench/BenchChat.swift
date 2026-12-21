#if DEBUG
  import AppKit
  import VisorKit

  /// Reading and the details drawer in the open chat.
  extension BenchScript {
    private static let drawer = "conversation.drawer"

    /// Holds k, then j, for a second and a half each, so the transcript ends near where it started.
    func holdLineKeys() async throws -> BenchSample {
      try readTranscript()

      return await hold("k", for: 1.5) + hold("j", for: 1.5)
    }

    /// Holds ctrl-u, then ctrl-d, for a second and a half each.
    func holdPageKeys() async throws -> BenchSample {
      try readTranscript()

      return await hold("u", control: true, for: 1.5) + hold("d", control: true, for: 1.5)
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

    /// Hides the details drawer and shows it again, on its `tab`.
    func toggleDrawer(on tab: ConversationTab) async throws -> BenchSample {
      let defaults = UserDefaults.standard

      defaults.set(tab.rawValue, forKey: ConversationTab.storageKey)
      try await rest(1)

      let hidden = try await frames.timed("", settle: 0.6, act: { defaults.set(false, forKey: Self.drawer) })
      let shown = try await frames.timed("", settle: 0.6, act: { defaults.set(true, forKey: Self.drawer) })

      defaults.removeObject(forKey: ConversationTab.storageKey)

      return hidden + shown
    }

    /// Back to `title` from Todos, which shows it from the app's cache.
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
