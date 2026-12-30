import AppKit

extension NSWindow {
  // oxlint-disable-next-line visor/comments -- AppKit shows an NSPopover in a private window class, so only the class name tells
  var isPopover: Bool { self is ExtensionPopup || NSStringFromClass(type(of: self)).contains("Popover") }
}
