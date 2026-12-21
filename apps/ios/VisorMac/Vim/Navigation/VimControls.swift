import AppKit
import SwiftUI
import VisorKit

enum VimControlRow: Hashable {
  case topBar, runHeader, pageTools
}

// oxlint-disable-next-line visor/comments -- SwiftUI buttons take keyboard focus only with Keyboard Navigation on in System Settings
/// Vim's cursor on a row of controls. SwiftUI buttons only take the keys when Keyboard Navigation is on in System
/// Settings, so the cursor finds the row's controls through accessibility, rings the one it is on and presses it.
@MainActor
final class VimControls {
  static let shared = VimControls()

  private static let pressable: Set<NSAccessibility.Role> = [
    .button, .popUpButton, .menuButton, .checkBox, .radioButton, .disclosureTriangle,
  ]

  private var anchors: [WeakAnchor] = []
  private weak var window: NSWindow?
  private weak var before: NSResponder?
  private var row: VimControlRow?
  private var at = 0
  private var ring: VimControlRing?
  private var clicks: Any?

  private struct WeakAnchor {
    weak var view: VimControlAnchorView?
  }

  private struct Control {
    let element: AnyObject
    let frame: CGRect
  }

  private init() {}

  fileprivate func register(_ view: VimControlAnchorView) {
    anchors.removeAll { $0.view == nil || $0.view === view }
    anchors.append(WeakAnchor(view: view))
  }

  fileprivate func unregister(_ view: VimControlAnchorView) {
    anchors.removeAll { $0.view == nil || $0.view === view }
  }

  func offers(_ row: VimControlRow, in window: NSWindow?) -> Bool {
    guard let window else { return false }

    return !rects(of: row, in: window).isEmpty
  }

  func land(on row: VimControlRow, in window: NSWindow?) {
    guard let window, !controls(of: row, in: window).isEmpty else { return NSSound.beep() }

    leave(restoring: false)
    before = window.firstResponder
    window.makeFirstResponder(nil)
    self.window = window
    self.row = row
    at = 0
    clicks = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { event in
      MainActor.assumeIsolated { VimControls.shared.leave(restoring: false) }

      return event
    }
    VimFocus.shared.keyboardActed(in: window, lift: true)
    show()
  }

  func answer(_ event: NSEvent) -> Bool? {
    guard let window, let row, event.window === window, let chord = KeyChord(event) else { return nil }

    let keys = Keyboard.shared.preferences.keys
    let pressed = { (action: String, arrow: String) in
      keys.sequences(action).contains([chord]) || (chord.key == arrow && !chord.held)
    }

    if pressed("nav.left", "ArrowLeft") {
      step(-1, row, window)
    } else if pressed("nav.right", "ArrowRight") {
      step(1, row, window)
    } else if !chord.held, chord.key == "Enter" || chord.key == " " {
      press(row, window)
    } else if chord.key == "Escape" {
      leave(restoring: true)
    } else {
      leave(restoring: true)
      return false
    }

    return true
  }

  func leave(restoring: Bool) {
    if let clicks { NSEvent.removeMonitor(clicks) }

    clicks = nil
    ring?.removeFromSuperview()
    ring = nil

    if restoring, let window, let before { window.makeFirstResponder(before) }

    window = nil
    row = nil
    before = nil
  }

  private func step(_ by: Int, _ row: VimControlRow, _ window: NSWindow) {
    let controls = controls(of: row, in: window)

    guard !controls.isEmpty else { return leave(restoring: true) }

    at = min(max(at + by, 0), controls.count - 1)
    show()
  }

  private func press(_ row: VimControlRow, _ window: NSWindow) {
    let controls = controls(of: row, in: window)

    guard controls.indices.contains(at) else { return leave(restoring: true) }

    let element = controls[at].element

    leave(restoring: true)

    if element.accessibilityPerformPress?() != true { _ = element.accessibilityPerformShowMenu?() }
  }

  private func show() {
    guard let window, let row, let frame = window.contentView?.superview else { return }

    let controls = controls(of: row, in: window)

    guard controls.indices.contains(at) else { return leave(restoring: true) }

    let ring = ring ?? VimControlRing()

    if ring.superview !== frame { frame.addSubview(ring, positioned: .above, relativeTo: nil) }

    ring.frame = frame.convert(window.convertFromScreen(controls[at].frame), from: nil).insetBy(dx: -3, dy: -3)
    ring.needsDisplay = true
    self.ring = ring
  }

  private func rects(of row: VimControlRow, in window: NSWindow) -> [CGRect] {
    anchors.removeAll { $0.view == nil }

    let shown = anchors.compactMap(\.view).filter {
      $0.row == row && $0.window === window && !$0.covered && !$0.isHiddenOrHasHiddenAncestor && !$0.bounds.isEmpty
    }
    let focus = VimFocus.shared
    let area = focus.area(of: before ?? window.firstResponder, in: window)
    let near = shown.filter { focus.area(of: $0, in: window) == area }

    return (near.isEmpty ? shown : near).map { window.convertToScreen($0.convert($0.bounds, to: nil)) }
  }

  private func controls(of row: VimControlRow, in window: NSWindow) -> [Control] {
    let rects = rects(of: row, in: window).map { $0.insetBy(dx: -2, dy: -2) }

    guard !rects.isEmpty else { return [] }

    var found: [Control] = []

    collect(window, into: &found, depth: 0) { frame in
      rects.contains { $0.contains(CGPoint(x: frame.midX, y: frame.midY)) }
    }

    return found.sorted {
      (-($0.frame.midY / 12).rounded(), $0.frame.minX) < (-($1.frame.midY / 12).rounded(), $1.frame.minX)
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI's accessibility nodes answer NSAccessibility's methods without declaring the protocol
  private func collect(_ node: AnyObject, into found: inout [Control], depth: Int, inside: (CGRect) -> Bool) {
    guard depth < 60 else { return }

    for child in node.accessibilityChildren?() ?? [] {
      let element = child as AnyObject

      guard element.isAccessibilityHidden?() != true else { continue }

      if let role = element.accessibilityRole?(), Self.pressable.contains(role),
        let frame = element.accessibilityFrame?(), !frame.isEmpty
      {
        if inside(frame), element.isAccessibilityEnabled?() != false {
          found.append(Control(element: element, frame: frame))
        }

        continue
      }

      if element.accessibilityRole?() != .scrollArea {
        collect(element, into: &found, depth: depth + 1, inside: inside)
      }
    }
  }
}

extension View {
  func vimControls(_ row: VimControlRow) -> some View { modifier(VimControlsModifier(row: row)) }
}

private struct VimControlsModifier: ViewModifier {
  let row: VimControlRow
  @Environment(\.vimCovered) private var covered

  func body(content: Content) -> some View {
    content.background { VimControlAnchor(row: row, covered: covered) }
  }
}

private struct VimControlAnchor: NSViewRepresentable {
  let row: VimControlRow
  let covered: Bool

  func makeNSView(context: Context) -> VimControlAnchorView { VimControlAnchorView(row: row) }

  func updateNSView(_ view: VimControlAnchorView, context: Context) {
    view.row = row
    view.covered = covered
  }
}

final class VimControlAnchorView: NSView {
  var row: VimControlRow
  var covered = false

  init(row: VimControlRow) {
    self.row = row
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      VimControls.shared.register(self)
    } else {
      VimControls.shared.unregister(self)
    }
  }
}

private final class VimControlRing: NSView {
  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func draw(_ dirtyRect: NSRect) {
    let width = CGFloat(VimFocusRing.shared.width)
    let box = bounds.insetBy(dx: width / 2, dy: width / 2)
    let radius = min(CGFloat(VimFocusRing.shared.defaultRadius), box.height / 2)
    let path = NSBezierPath(roundedRect: box, xRadius: radius, yRadius: radius)

    path.lineWidth = width
    NSColor(Palette.blue).setStroke()
    path.stroke()
  }
}
