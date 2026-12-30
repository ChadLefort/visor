#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func paneKeys(_ script: BenchScript, chat: String) -> [BenchStep] {
      let writing = { (vim: Bool, panes: Int) in
        {
          try await script.useVim(vim)
          try await script.arrange(tabs: 1, panes: panes)
          try await script.open(chat)
          _ = try script.composer()
        }
      }

      return [
        BenchStep("type into new tab", .settling(), prepare: writing(false, 1)) { try await script.typeIntoNewTab() },
        BenchStep("close pane from composer", .settling(), prepare: writing(false, 2)) {
          try await script.closePaneFromComposer()
        },
        BenchStep("up from composer after another pane", .settling(), prepare: writing(true, 2)) {
          try await script.goUpAfterAnotherPane()
        },
      ]
        + [1, 2].map { panes in
          BenchStep(
            "leave history search with \(panes) pane\(panes == 1 ? "" : "s")", .settling(),
            prepare: { try await script.searchHistory(panes: panes) }
          ) { try await script.leaveHistorySearch() }
        }
    }
  }

  extension BenchScript {
    private var store: PaneStore { .shared }

    // oxlint-disable-next-line visor/comments -- AppKit queues keys pressed while the main thread is busy and sends them in one run loop turn
    /// Presses Command-T and the letters after it in one turn, as fast typing arrives while the tab is still built.
    func typeIntoNewTab() async throws -> BenchSample {
      let search = "code"

      return try await frames.timed(
        "The letters after Command-T didn't reach the new tab.",
        until: { (self.window.firstResponder as? NSTextView)?.string == search },
        act: {
          self.press("t", command: true)

          for letter in search { self.press(letter) }
        })
    }

    func closePaneFromComposer() async throws -> BenchSample {
      try await frames.timed(
        "Command-D closed no pane.", until: { self.store.shown.panes.count == 1 },
        act: { self.press("d", command: true) })
    }

    func goUpAfterAnotherPane() async throws -> BenchSample {
      for key: Character in ["l", "h"] {
        press(key, control: true)
        try await rest(0.5)
      }

      return try await frames.timed(
        "Control-K stayed in the composer.", until: { self.window.firstResponder is TranscriptDocument },
        act: { self.press("k", control: true) })
    }

    func searchHistory(panes: Int) async throws {
      try await useVim(true)
      try await arrange(tabs: 1, panes: panes)
      try await openGitDrawer()
      UserDefaults.standard.set(ConversationTab.history.rawValue, forKey: ConversationTab.storageKey)
      try await frames.until("History listed no commit.") { BenchWindow.element("commit:", in: self.window) != nil }
      PaneFocus.focus(.inspector, in: window)
      try await frames.until("The history search didn't take the keys.") { self.searches }
    }

    func leaveHistorySearch() async throws -> BenchSample {
      try await move("j", "Control-J stayed in the history search.") {
        !self.searches && PaneFocus.inInspector(self.window.firstResponder, in: self.window)
      } + move("k", "Control-K didn't go back to the history search.") { self.searches }
        + move("h", "Control-H stayed in the drawer.") { self.window.firstResponder is TranscriptDocument }
    }

    private var searches: Bool {
      PaneFocus.inInspector(window.firstResponder, in: window)
        && TextVim.shared.isQuietNormal(for: window.firstResponder)
    }

    private func move(
      _ key: Character, _ failure: String, until moved: @escaping () -> Bool
    ) async throws -> BenchSample {
      try await frames.timed(failure, until: moved, act: { self.press(key, control: true) })
    }

    private func press(_ key: Character, control: Bool = false, command: Bool = false) {
      send(key, .keyDown, control: control, command: command)
      send(key, .keyUp, control: control, command: command)
    }
  }
#endif
