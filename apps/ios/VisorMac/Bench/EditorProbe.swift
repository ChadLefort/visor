#if DEBUG
  import AppKit
  import WebKit

  // oxlint-disable-next-line visor/comments -- WKWebView draws in another process, so only the window server's copy of the window shows its pixels
  /// Whether the Code editor shows on screen: its web view in the window with nothing hiding it, and a capture of
  /// the window with content where it draws. The web view draws in another process, which a view's own snapshot
  /// can't see, so the script that launched the check takes the capture: `capture` asks for it in `<out>.shot`.
  struct EditorProbe {
    let window: NSWindow
    let out: String

    func visible(_ session: CodeSession, showing path: String?) async throws {
      guard let web = session.shownWebView else { throw BenchFailure("The session has no web view.") }

      try placed(web)
      try uncovered(web)

      guard !HistorySwipe.shared.covering else { throw BenchFailure("A history swipe's stage still covers the page.") }

      if let path {
        guard session.editor.active == path else {
          throw BenchFailure("The editor shows \(session.editor.active ?? "nothing"), not \(path).")
        }

        try await drawn(web, path: path)
      }

      // A short file draws only at the top of a tall editor, and a picture only in its middle, so either the whole
      // editor or its top shows content.
      let whole = web.convert(web.bounds, to: nil)
      let top = CGRect(
        x: whole.minX, y: whole.maxY - min(whole.height, 260), width: whole.width, height: min(whole.height, 260))
      let share = max(try await content(in: whole), try await content(in: top))

      guard share >= Self.least else {
        throw BenchFailure("The window shows \(Self.percent(share)) content where the editor draws: it looks blank.")
      }
    }

    private static let least = 0.003

    private static func percent(_ share: Double) -> String { String(format: "%.2f%%", share * 100) }

    private func placed(_ web: WKWebView) throws {
      guard web.window === window else {
        throw BenchFailure("The web view is in \(web.window.map { "window \($0.windowNumber)" } ?? "no window").")
      }

      var view: NSView? = web

      while let shown = view {
        let opacity = (shown.layer?.presentation() ?? shown.layer)?.opacity ?? 1

        if shown.isHidden || shown.alphaValue < 0.99 || opacity < 0.99 {
          throw BenchFailure(
            "\(type(of: shown)) above the web view is hidden or faded (alpha \(shown.alphaValue), layer \(opacity)).")
        }

        view = shown.superview
      }

      let frame = web.convert(web.bounds, to: nil)
      let room = window.contentView?.bounds ?? .zero

      guard frame.width >= 300, frame.height >= 200, room.intersection(frame).width >= frame.width * 0.9 else {
        throw BenchFailure("The web view sits at \(Self.describe(frame)) in a \(Self.describe(room)) window.")
      }
    }

    private func uncovered(_ web: WKWebView) throws {
      let frame = web.convert(web.bounds, to: nil)

      let points = [
        CGPoint(x: frame.midX, y: frame.midY), CGPoint(x: frame.minX + 120, y: frame.maxY - 80),
        CGPoint(x: frame.minX + 8, y: frame.midY), CGPoint(x: frame.maxX - 8, y: frame.midY),
      ]

      for point in points {
        guard let frameView = window.contentView?.superview, let hit = frameView.hitTest(point) else {
          throw BenchFailure("Nothing in the window takes a click at \(Self.describe(point)).")
        }

        guard hit === web || hit.isDescendant(of: web) else {
          throw BenchFailure("\(type(of: hit)) covers the editor at \(Self.describe(point)).")
        }
      }
    }

    private func drawn(_ web: WKWebView, path: String) async throws {
      let script = """
        const editor = document.querySelector('.cm-editor');
        const lines = document.querySelectorAll('.cm-line').length;
        const picture = [...document.querySelectorAll('img')].some((img) => img.naturalWidth > 0 && img.getBoundingClientRect().width > 0);
        return document.visibilityState + ' ' + (editor ? lines : -1) + ' ' + picture;
        """
      let deadline = ContinuousClock.now + .seconds(8)
      var answer = "no answer"

      while ContinuousClock.now < deadline {
        answer = (try? await web.callAsyncJavaScript(script, contentWorld: .page)) as? String ?? "no answer"

        let parts = answer.split(separator: " ")

        if parts.count == 3, parts[0] == "visible", (Int(parts[1]) ?? 0) > 0 || parts[2] == "true" { return }

        try await Task.sleep(for: .milliseconds(200))
      }

      throw BenchFailure("The page shows \(path) as \(answer) (visibility, lines, picture).")
    }

    /// The share of the window's pixels in `rect` (window points) that differ from the commonest color there.
    func content(in rect: CGRect) async throws -> Double {
      let image = try await capture()
      let scale = CGFloat(image.width) / window.frame.width
      let crop = CGRect(
        x: rect.minX * scale, y: (window.frame.height - rect.maxY) * scale, width: rect.width * scale,
        height: rect.height * scale
      ).integral

      guard let region = image.cropping(to: crop) else { throw BenchFailure("The capture has no \(crop).") }

      return Self.share(of: region)
    }

    private static func share(of image: CGImage) -> Double {
      let width = image.width
      let height = image.height
      var pixels = [UInt8](repeating: 0, count: width * height * 4)
      let drawn = pixels.withUnsafeMutableBytes { bytes in
        CGContext(
          data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ).map { context in
          context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
          return true
        } ?? false
      }

      guard drawn, width * height > 0 else { return 0 }

      var counts: [Int: Int] = [:]

      for at in stride(from: 0, to: pixels.count, by: 4) {
        counts[Int(pixels[at] >> 4) << 8 | Int(pixels[at + 1] >> 4) << 4 | Int(pixels[at + 2] >> 4), default: 0] += 1
      }

      let common = counts.max { $0.value < $1.value }?.key ?? 0
      let base = [(common >> 8) & 15, (common >> 4) & 15, common & 15].map { $0 * 16 + 8 }
      var differing = 0

      for at in stride(from: 0, to: pixels.count, by: 4) {
        let apart = (0..<3).map { abs(Int(pixels[at + $0]) - base[$0]) }.max() ?? 0

        if apart > 40 { differing += 1 }
      }

      return Double(differing) / Double(width * height)
    }

    // oxlint-disable-next-line visor/comments -- screencapture now and then writes nothing for a window mid-redraw
    /// The window as the window server shows it, asked of the script that launched the check; a capture that comes
    /// back empty, as screencapture's now and then does, is asked again once.
    private func capture() async throws -> CGImage {
      do { return try await captureOnce() } catch { return try await captureOnce() }
    }

    private func captureOnce() async throws -> CGImage {
      let request = out + ".shot"
      let picture = out + ".png"

      try? FileManager.default.removeItem(atPath: picture)
      try Data("\(window.windowNumber) \(picture)".utf8).write(to: URL(filePath: request))

      let deadline = ContinuousClock.now + .seconds(15)

      while FileManager.default.fileExists(atPath: request) {
        guard ContinuousClock.now < deadline else { throw BenchFailure("Nothing took the capture \(request) asked.") }

        try await Task.sleep(for: .milliseconds(50))
      }

      guard let image = NSImage(contentsOfFile: picture)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        throw BenchFailure("The capture \(picture) didn't load.")
      }

      return image
    }

    static func describe(_ rect: CGRect) -> String {
      "\(Int(rect.minX)),\(Int(rect.minY)) \(Int(rect.width))x\(Int(rect.height))"
    }

    static func describe(_ point: CGPoint) -> String { "\(Int(point.x)),\(Int(point.y))" }
  }
#endif
