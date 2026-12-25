#if DEBUG
  import AppKit

  enum BenchWindow {
    // oxlint-disable-next-line visor/comments -- tiling window managers resize standard windows and leave dialogs where they are
    /// Calls each of the app's windows a dialog, so a tiling window manager leaves it at the size the bench gives it.
    static func keepFromTiling() {
      NotificationCenter.default.addObserver(forName: NSWindow.didUpdateNotification, object: nil, queue: nil) { _ in
        MainActor.assumeIsolated {
          for window in NSApp.windows where window.styleMask.contains(.titled) {
            if window.accessibilitySubrole() != .dialog { window.setAccessibilitySubrole(.dialog) }
          }
        }
      }
    }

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
        try await poll("") { (try? size(window)) == true && sized() && window.isKeyWindow && frontmost() }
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

    static func transcripts(in window: NSWindow, short: Bool = false) -> [NSScrollView] {
      views(under: window.contentView).filter { (list: NSScrollView) in
        list.accessibilityIdentifier() == "transcript" && !list.isHiddenOrHasHiddenAncestor
          && (short || (list.documentView?.frame.height ?? 0) > list.contentView.bounds.height)
      }
    }

    // oxlint-disable-next-line visor/comments -- AppKit window coordinates grow upward
    /// The message box of `list`'s chat: the editable text view over the lower half of its column, or nearest below
    /// it, as the transcript scrolls on under its composer. Window coordinates grow upward.
    static func editor(below list: NSScrollView, in window: NSWindow) -> NSView? {
      let room = list.convert(list.bounds, to: nil)

      return editors(under: window.contentView)
        .filter { field in
          let frame = field.convert(field.bounds, to: nil)

          return frame.midY < room.midY && frame.midX > room.minX && frame.midX < room.maxX
        }
        .max { $0.convert($0.bounds, to: nil).maxY < $1.convert($1.bounds, to: nil).maxY }
    }

    static func editors(in window: NSWindow) -> [NSView] { editors(under: window.contentView) }

    static func describeEditors(in window: NSWindow) -> String {
      "\(editors(in: window).count) editable fields"
    }

    // oxlint-disable-next-line visor/comments -- an NSTextField edits through its window's shared field editor
    /// Editable text views and text fields; a text field types into its window's field editor once it's focused.
    private static func editors(under view: NSView?) -> [NSView] {
      guard let view else { return [] }

      let editable = (view as? NSTextView)?.isEditable == true || (view as? NSTextField)?.isEditable == true

      return (editable ? [view] : []) + view.subviews.flatMap(editors)
    }

    // oxlint-disable-next-line visor/comments -- SwiftUI's accessibility nodes answer NSAccessibility's methods without declaring the protocol
    /// The first accessibility element whose identifier starts with `prefix`.
    static func element(_ prefix: String, in window: NSWindow) -> AnyObject? {
      element(under: window) { $0.accessibilityIdentifier?()?.hasPrefix(prefix) == true }
    }

    private static func element(under node: AnyObject, where matches: (AnyObject) -> Bool) -> AnyObject? {
      for case let child as AnyObject in node.accessibilityChildren?() ?? [] {
        if matches(child) { return child }

        if let found = element(under: child, where: matches) { return found }
      }

      return nil
    }

    static func element(labelled label: String, in window: NSWindow) -> CGPoint? {
      guard
        let node = element(under: window, where: { $0.accessibilityLabel?()?.hasPrefix(label) == true }),
        let frame = node.accessibilityFrame?(), !frame.isEmpty
      else { return nil }

      return window.convertPoint(fromScreen: CGPoint(x: frame.midX, y: frame.midY))
    }

    static func pageList(in window: NSWindow) -> NSScrollView? {
      lists(in: window)
        .filter { list in
          let shown = list.convert(list.visibleRect, to: nil)

          return !shown.isEmpty && list.alphaValue > 0 && shown.midX > 300
        }
        .max { room($0) < room($1) }
    }

    static func sideList(in window: NSWindow, within xs: ClosedRange<CGFloat>) -> NSScrollView? {
      lists(in: window)
        .filter { list in
          let shown = list.convert(list.visibleRect, to: nil)

          return !shown.isEmpty && xs.contains(shown.midX)
        }
        .max { room($0) < room($1) }
    }

    static func tables(
      in window: NSWindow, within xs: ClosedRange<CGFloat> = -.infinity ... .infinity
    ) -> [NSTableView] {
      shown(in: window, within: xs)
    }

    static func pageRows(in window: NSWindow) -> PageRowsView? {
      shown(in: window, within: -.infinity ... .infinity).first
    }

    static func scrollers(in window: NSWindow, within xs: ClosedRange<CGFloat>) -> [NSScrollView] {
      shown(in: window, within: xs)
    }

    private static func shown<Kind: NSView>(in window: NSWindow, within xs: ClosedRange<CGFloat>) -> [Kind] {
      views(under: window.contentView).filter { (view: Kind) in
        let shown = view.convert(view.visibleRect, to: nil)

        return !view.isHiddenOrHasHiddenAncestor && !shown.isEmpty && xs.contains(shown.midX)
      }
    }

    static func room(_ list: NSScrollView) -> CGFloat {
      (list.documentView?.frame.height ?? 0) - list.contentView.bounds.height
    }

    static func describeLists(in window: NSWindow) -> String {
      lists(in: window).map(describe).joined(separator: "; ")
    }

    static func describe(_ list: NSScrollView) -> String {
      let shown = list.convert(list.visibleRect, to: nil)

      return
        "\(type(of: list)) \(Int(shown.minX)),\(Int(shown.minY)) \(Int(shown.width))x\(Int(shown.height)) with \(Int(room(list))) pt to scroll"
    }

    private static func lists(in window: NSWindow) -> [NSScrollView] {
      views(under: window.contentView).filter { (list: NSScrollView) in
        !list.isHiddenOrHasHiddenAncestor
          && (list.documentView?.frame.height ?? 0) > list.contentView.bounds.height + 20
      }
    }

    private static func transcript(under view: NSView) -> NSScrollView? {
      guard !view.isHidden else { return nil }

      if let list = view as? NSScrollView, list.accessibilityIdentifier() == "transcript" { return list }

      for inner in view.subviews {
        if let found = transcript(under: inner) { return found }
      }

      return nil
    }

    static func outline(in window: NSWindow) -> OutlineTicksView? {
      views(under: window.contentView).first
    }

    private static func views<Kind: NSView>(under view: NSView?) -> [Kind] {
      guard let view else { return [] }

      return ((view as? Kind).map { [$0] } ?? []) + view.subviews.flatMap { views(under: $0) }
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
