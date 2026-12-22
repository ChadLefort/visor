#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- SwiftUI builds its accessibility tree for clients in other processes
  /// Finds a control by name. SwiftUI builds its accessibility elements for a client in another process, so the script
  /// that launched the bench looks: the app asks in `<out>.find` and reads the answer from `<out>.found`.
  struct BenchFinder {
    enum How: String {
      case find, press
      case text
    }

    let window: NSWindow
    let out: String

    func element(
      named name: String, within xs: ClosedRange<CGFloat>, ys: ClosedRange<CGFloat> = -1e6...1e6, by how: How = .find
    ) async throws -> CGRect? {
      let ask = out + ".find"
      let answer = out + ".found"
      let left = window.convertPoint(toScreen: CGPoint(x: xs.lowerBound, y: 0)).x
      let right = window.convertPoint(toScreen: CGPoint(x: xs.upperBound, y: 0)).x
      let height = NSScreen.screens.first?.frame.height ?? 0
      let top = height - window.convertPoint(toScreen: CGPoint(x: 0, y: ys.upperBound)).y
      let bottom = height - window.convertPoint(toScreen: CGPoint(x: 0, y: ys.lowerBound)).y

      try? FileManager.default.removeItem(atPath: answer)
      try Data("\(how.rawValue) \(Int(left)) \(Int(right)) \(Int(top)) \(Int(bottom)) \(name)".utf8).write(
        to: URL(filePath: ask))

      let deadline = ContinuousClock.now + .seconds(15)

      while !FileManager.default.fileExists(atPath: answer) {
        guard ContinuousClock.now < deadline else { throw BenchFailure("Nothing answered \(ask).") }

        try await Task.sleep(for: .milliseconds(50))
      }

      let parts = try String(contentsOfFile: answer, encoding: .utf8).split(whereSeparator: \.isWhitespace)
        .compactMap { Double($0) }

      guard parts.count == 4 else { return nil }

      return window.convertFromScreen(
        CGRect(x: parts[0], y: height - parts[1] - parts[3], width: parts[2], height: parts[3]))
    }
  }
#endif
