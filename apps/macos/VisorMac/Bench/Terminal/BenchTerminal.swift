#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func writing(_ script: BenchScript, heavy: String) -> [BenchStep] {
      [
        BenchStep("terminal output", prepare: script.openTerminal) { try await script.printInTerminal() },
        BenchStep("typing markdown", .init(answers: true), prepare: opening(script, heavy)) {
          try await script.typeMarkdown()
        },
      ]
    }
  }

  extension BenchScript {
    private static let markdown =
      "# Plan\n\n- **bold** and _slanted_ words\n- `code` with a [link](https://example.com)\n\n> A quote\n\n```swift\nlet x = 1\n```\n"

    func openTerminal() async throws {
      let store = PaneStore.shared

      if terminal == nil {
        try await show([])

        guard let pane = store.open(.right, beside: store.shown.focused), let model = store.models[pane] else {
          throw BenchFailure("Visor opened no pane for a terminal.")
        }

        model.show(.terminal(TerminalPaneModel(source: .sample)))
      }

      try await frames.until("The terminal didn't start.") { self.terminal?.status == .live }
      try await rest(0.6)
    }

    func printInTerminal() async throws -> BenchSample {
      let pump = try liveTerminal()

      defer { pump.stop() }

      return await frames.sample { $0 < 4 }
    }

    func typeMarkdown() async throws -> BenchSample {
      let field = try composer()
      let end = { NSRange(location: field.string.utf16.count, length: 0) }
      var left = Self.markdown[...]
      var walls: [Double] = []
      var sent: CFTimeInterval?
      let sample = await frames.sample { _ in
        if let at = sent { walls.append((CACurrentMediaTime() - at) * 1000) }

        guard let next = left.popFirst() else { return false }

        sent = CACurrentMediaTime()
        field.insertText(String(next), replacementRange: end())

        return true
      }

      guard field.string.contains("let x = 1") else {
        throw BenchFailure("The Markdown didn't land in the message box.")
      }

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await rest(0.3)

      var timed = sample

      timed.walls = walls

      return timed
    }
  }
#endif
