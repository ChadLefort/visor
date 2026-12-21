#if DEBUG
  import AppKit

  /// A control the window's accessibility tree names, where it sits in window points.
  struct EditorElement {
    let frame: CGRect

    var center: CGPoint { CGPoint(x: frame.midX, y: frame.midY) }
  }

  extension EditorCheckRun {
    // oxlint-disable-next-line visor/comments -- SwiftUI builds its accessibility tree for clients in other processes
    /// The first button whose title, description or help is `name`, with its left edge within `xs` and its middle
    /// within `ys` (window points). SwiftUI builds its buttons' accessibility elements for a client in another process, so the script
    /// that launched the check finds it: the app asks in `<out>.find` and reads the answer from `<out>.found`.
    func element(
      named name: String, within xs: ClosedRange<CGFloat>, ys: ClosedRange<CGFloat> = -1e6...1e6, press: Bool = false
    ) async throws -> EditorElement? {
      let ask = probe.out + ".find"
      let answer = probe.out + ".found"
      let left = window.convertPoint(toScreen: CGPoint(x: xs.lowerBound, y: 0)).x
      let right = window.convertPoint(toScreen: CGPoint(x: xs.upperBound, y: 0)).x
      let height = NSScreen.screens.first?.frame.height ?? 0
      let top = height - window.convertPoint(toScreen: CGPoint(x: 0, y: ys.upperBound)).y
      let bottom = height - window.convertPoint(toScreen: CGPoint(x: 0, y: ys.lowerBound)).y

      try? FileManager.default.removeItem(atPath: answer)
      try Data("\(press ? "press" : "find") \(Int(left)) \(Int(right)) \(Int(top)) \(Int(bottom)) \(name)".utf8).write(
        to: URL(filePath: ask))

      let deadline = ContinuousClock.now + .seconds(15)

      while !FileManager.default.fileExists(atPath: answer) {
        guard ContinuousClock.now < deadline else { throw BenchFailure("Nothing answered \(ask).") }

        try await Task.sleep(for: .milliseconds(50))
      }

      let parts = try String(contentsOfFile: answer, encoding: .utf8).split(whereSeparator: \.isWhitespace)
        .compactMap { Double($0) }

      guard parts.count == 4, let screen = NSScreen.screens.first else { return nil }

      let flipped = CGRect(
        x: parts[0], y: screen.frame.height - parts[1] - parts[3], width: parts[2], height: parts[3])

      return EditorElement(frame: window.convertFromScreen(flipped))
    }
  }
#endif
