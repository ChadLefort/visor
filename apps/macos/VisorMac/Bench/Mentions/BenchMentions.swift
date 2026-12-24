#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func mentions(_ script: BenchScript, heavy: String) -> [BenchStep] {
      [
        BenchStep("typing among mentions", .init(answers: true), prepare: opening(script, heavy)) {
          try await script.typeAmongMentions()
        }
      ]
    }
  }

  extension BenchScript {
    private static let mentioned = 40

    /// Types into the middle of a draft of forty model mentions. Each key's time is what it held the main thread for,
    /// styling and layout included, not the wait for the next frame.
    func typeAmongMentions() async throws -> BenchSample {
      let field = try composer()

      guard let model = app.catalog.models.first else { throw BenchFailure("The demo has no model to mention.") }

      let half = String(repeating: "Ask @\(model.reference) about it.\n", count: Self.mentioned / 2)

      field.insertText(half + half, replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      field.setSelectedRange(NSRange(location: half.utf16.count, length: 0))
      try await rest(0.5)

      var left = "The plan before the next one starts. "[...]
      var walls: [Double] = []
      let sample = await frames.sample { _ in
        guard let next = left.popFirst() else { return false }

        let pressed = CACurrentMediaTime()

        field.insertText(String(next), replacementRange: NSRange(location: NSNotFound, length: 0))
        walls.append((CACurrentMediaTime() - pressed) * 1000)

        return true
      }

      guard field.string.contains("before the next one starts. Ask") else {
        throw BenchFailure("The words didn't land between the mentions.")
      }

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await rest(0.3)

      var timed = sample

      timed.walls = walls

      return timed
    }
  }
#endif
