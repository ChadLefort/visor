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

    private func press(_ key: Character, control: Bool = false, command: Bool = false) {
      send(key, .keyDown, control: control, command: command)
      send(key, .keyUp, control: control, command: command)
    }
  }
#endif
