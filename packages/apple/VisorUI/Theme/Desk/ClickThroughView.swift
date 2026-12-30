#if os(macOS)
  import AppKit

  class ClickThroughView: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
  }
#endif
