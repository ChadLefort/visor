#if DEBUG
  import AppKit

  enum BenchWindow {
    static func main() async throws -> NSWindow {
      var found: NSWindow?

      try await poll("The window didn't open.", every: 1) {
        found = NSApp.windows.first { $0.isVisible && !($0 is NSPanel) && $0.frame.width >= 600 }

        return found != nil
      }

      guard let found else { throw BenchFailure("The window didn't open.") }

      return found
    }

    @discardableResult
    static func size(_ window: NSWindow) throws -> Bool {
      guard let size = CaptureFrame.size else { throw BenchFailure("-captureFrame names no size.") }

      // oxlint-disable-next-line visor/comments -- macOS Dock and menu bar overlap rules
      // The Dock may overlap the window; the menu bar can't, so the room is the screen below it.
      guard
        let screen = NSScreen.screens.first(where: {
          $0.frame.width >= size.width && $0.visibleFrame.maxY - $0.frame.minY >= size.height
        })
      else { throw BenchFailure("No display fits a \(Int(size.width))x\(Int(size.height)) window.") }

      let frame = NSRect(
        x: screen.frame.minX, y: screen.visibleFrame.maxY - size.height, width: size.width, height: size.height)

      guard window.frame != frame else { return true }

      window.setFrame(frame, display: true)

      return false
    }

    static func bringToFront(_ window: NSWindow) async throws {
      NSApp.activate()
      window.makeKeyAndOrderFront(nil)

      let sized = { window.frame.size == CaptureFrame.size }
      let frontmost = { NSApp.isActive && NSWorkspace.shared.frontmostApplication == .current }

      do {
        try await poll("") { sized() && window.isKeyWindow && frontmost() }
      } catch {
        throw BenchFailure(
          "The window was \(Int(window.frame.width))x\(Int(window.frame.height))"
            + "\(window.isKeyWindow ? "" : ", not key")\(frontmost() ? "" : ", not frontmost").")
      }
    }

    // oxlint-disable-next-line visor/comments -- macOS occlusion counts a fully covered window as hidden
    /// Another window over the whole of this one, so macOS counts it as hidden, as under another app's window.
    static func cover(_ window: NSWindow) async throws -> NSWindow {
      let cover = NSWindow(contentRect: window.frame, styleMask: .borderless, backing: .buffered, defer: false)

      cover.isReleasedWhenClosed = false
      cover.isOpaque = true
      cover.backgroundColor = .black
      cover.level = .floating
      cover.orderFrontRegardless()

      try await poll("macOS still counted the covered window as visible.") {
        !window.occlusionState.contains(.visible)
      }

      return cover
    }

    static func transcript(in window: NSWindow) -> NSScrollView? {
      window.contentView.flatMap(transcript)
    }

    private static func transcript(under view: NSView) -> NSScrollView? {
      if let list = view as? NSScrollView, list.accessibilityIdentifier() == "transcript" { return list }

      for inner in view.subviews {
        if let found = transcript(under: inner) { return found }
      }

      return nil
    }

    // oxlint-disable-next-line visor/comments -- the display link stops while its window is hidden
    // On the clock and not the display link, which stops while its window is hidden.
    private static func poll(_ what: String, every milliseconds: Int = 20, _ met: () -> Bool) async throws {
      let deadline = ContinuousClock.now + .seconds(10)

      while !met() {
        guard ContinuousClock.now < deadline else { throw BenchFailure(what) }

        try await Task.sleep(for: .milliseconds(milliseconds))
      }
    }
  }
#endif
