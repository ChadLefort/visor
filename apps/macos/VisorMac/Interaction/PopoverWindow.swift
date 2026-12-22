import AppKit

extension NSWindow {
  // oxlint-disable-next-line visor/comments -- AppKit shows an NSPopover in a private window class
  /// Whether this is a popover's own window, which only its class name tells.
  var isPopover: Bool { self is ExtensionPopup || NSStringFromClass(type(of: self)).contains("Popover") }
}
