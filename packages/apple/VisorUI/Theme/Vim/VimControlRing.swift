#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  final class VimControlRing: NSView {
    static let pressable: Set<NSAccessibility.Role> = [
      .button, .popUpButton, .menuButton, .checkBox, .radioButton, .disclosureTriangle,
    ]

    var capsule = false

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func draw(_ dirtyRect: NSRect) {
      let width = CGFloat(VimFocusRing.shared.width)
      let box = bounds.insetBy(dx: width / 2, dy: width / 2)
      let round = min(box.width, box.height) / 2
      let radius = capsule ? round : min(CGFloat(VimFocusRing.shared.defaultRadius), round)
      let path = NSBezierPath(roundedRect: box, xRadius: radius, yRadius: radius)

      path.lineWidth = width
      NSColor(Palette.blue).setStroke()
      path.stroke()
    }
  }
#endif
