#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  // oxlint-disable-next-line visor/comments -- SwiftUI buttons take keyboard focus only with Keyboard Navigation on in System Settings
  /// Lets Tab reach a sheet's buttons, checkboxes and menus, and not only its text fields, as SwiftUI leaves those out
  /// until Keyboard Navigation is on in System Settings. With Vim on, its down and up keys step the same way.
  struct SheetKeys: NSViewRepresentable {
    enum Reach {
      case sheet
      case card
    }

    var reach = Reach.sheet
    @Environment(\.vimKeys) private var vim

    func makeNSView(context: Context) -> SheetKeysView { SheetKeysView(reach: reach, vim: vim) }

    func updateNSView(_ view: SheetKeysView, context: Context) {}
  }

  final class SheetKeysView: NSView {
    private enum Stop {
      case field(NSView)
      case control(AnyObject)
    }

    // oxlint-disable-next-line visor/comments -- AppKit calls local event monitors in the order they were added
    /// The card whose ring has the keys. The app's own key monitor hears a key first, so it asks here before it scrolls
    /// or runs a shortcut.
    private(set) static weak var keyed: SheetKeysView?

    private static let adjustable: Set<NSAccessibility.Role> = [.slider, .incrementor]
    private static let windowButtons: Set<NSAccessibility.Subrole> = [
      .closeButton, .minimizeButton, .zoomButton, .fullScreenButton,
    ]

    private let reach: SheetKeys.Reach
    private let vim: (any VimKeys)?
    private let ring = VimControlRing()
    private var at: Int?
    private var monitor: Any?

    private var typing: Bool { (window?.firstResponder as? NSTextView)?.isEditable == true }

    init(reach: SheetKeys.Reach, vim: (any VimKeys)?) {
      self.reach = reach
      self.vim = vim
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if let monitor { NSEvent.removeMonitor(monitor) }

      monitor = nil
      leave()

      guard window != nil else { return }

      monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown, .scrollWheel]) {
        [weak self] event in
        MainActor.assumeIsolated { self?.takes(event) == true } ? nil : event
      }
    }

    func takes(_ event: NSEvent) -> Bool {
      guard let window, event.window === window, window.attachedSheet == nil else { return false }

      guard event.type == .keyDown else {
        leave()

        return false
      }

      if let by = step(for: event) {
        move(by, in: window)

        return true
      }

      if typing { leave() }

      if at != nil, reach == .card, KeyChord(event)?.key == "Escape" {
        leave()

        return true
      }

      guard let at, event.modifierFlags.isDisjoint(with: [.command, .option, .control]) else { return false }

      let stops = stops(in: window)

      guard stops.indices.contains(at), case .control(let element) = stops[at].stop else { return false }

      let taken = press(event, on: element)

      if taken { Task { show() } }

      return taken
    }

    private func step(for event: NSEvent) -> Int? {
      let held = event.modifierFlags.intersection([.command, .option, .control, .shift])

      if event.specialKey == .tab || event.specialKey == .backTab {
        let editsText = (window?.firstResponder as? NSTextView).map { $0.isEditable && !$0.isFieldEditor } == true

        guard held.isSubset(of: .shift), !NSApp.isFullKeyboardAccessEnabled, !editsText else { return nil }
        guard reach == .sheet || !typing || typesHere else { return nil }

        return held.isEmpty ? 1 : -1
      }

      guard let vim, vim.on, !typing, reach == .sheet || at != nil, let chord = KeyChord(event) else {
        return nil
      }

      let keys = vim.map

      if keys.sequences("nav.down").contains([chord]) { return 1 }

      return keys.sequences("nav.up").contains([chord]) ? -1 : nil
    }

    private func press(_ event: NSEvent, on element: AnyObject) -> Bool {
      let adjusts = element.accessibilityRole?().map(Self.adjustable.contains) == true

      switch event.specialKey {
      case .leftArrow where adjusts: return element.accessibilityPerformDecrement?() == true
      case .rightArrow where adjusts: return element.accessibilityPerformIncrement?() == true
      case .carriageReturn where element.accessibilityRole?() == .button: break
      default: guard event.charactersIgnoringModifiers == " " else { return false }
      }

      return element.accessibilityPerformPress?() == true || element.accessibilityPerformShowMenu?() == true
    }

    private func move(_ by: Int, in window: NSWindow) {
      let stops = stops(in: window)

      guard !stops.isEmpty else { return }

      let from = typing ? stops.firstIndex { holdsCaret($0.stop) } : at
      let next = from.map { ($0 + by + stops.count) % stops.count } ?? (by > 0 ? 0 : stops.count - 1)

      at = next

      switch stops[next].stop {
      case .field(let field):
        ring.removeFromSuperview()
        window.makeFirstResponder(field)
        field.scrollToVisible(field.bounds)
      case .control:
        window.makeFirstResponder(nil)
        if reach == .card { Self.keyed = self }
        reveal(stops[next].frame, in: window)
        Task { show() }
      }
    }

    private var typesHere: Bool {
      guard let window else { return false }

      return stops(in: window).contains { holdsCaret($0.stop) }
    }

    private func holdsCaret(_ stop: Stop) -> Bool {
      guard case .field(let field) = stop, let caret = window?.firstResponder as? NSView else { return false }

      return caret.isDescendant(of: field)
    }

    private func reveal(_ frame: CGRect, in window: NSWindow) {
      let target = window.convertFromScreen(frame)

      for case let document? in views(of: NSScrollView.self, in: window.contentView).map(\.documentView) {
        let local = document.convert(target, from: nil)

        if document.bounds.contains(CGPoint(x: local.midX, y: local.midY)) {
          document.scrollToVisible(local.insetBy(dx: 0, dy: -Space.md))
        }
      }
    }

    private func show() {
      guard let window, let at, let frame = window.contentView?.superview else { return }

      let stops = stops(in: window)

      guard stops.indices.contains(at), case .control = stops[at].stop else { return leave() }

      if ring.superview !== frame { frame.addSubview(ring, positioned: .above, relativeTo: nil) }

      ring.frame = frame.convert(window.convertFromScreen(stops[at].frame), from: nil).insetBy(dx: -5, dy: -4)
      ring.needsDisplay = true
    }

    private func leave() {
      at = nil
      if Self.keyed === self { Self.keyed = nil }
      ring.removeFromSuperview()
    }

    private func stops(in window: NSWindow) -> [(stop: Stop, frame: CGRect)] {
      let own = window.convertToScreen(convert(bounds, to: nil))
      let editors = views(of: NSTextView.self, in: window.contentView).filter { $0.isEditable && !$0.isFieldEditor }
      let fields = views(of: NSTextField.self, in: window.contentView).filter { $0.isEditable && $0.isEnabled }
      var found = (editors + fields)
        .filter { reach == .sheet || own.contains(shownFrame(of: $0, in: window)) }
        .map { (stop: Stop.field($0), frame: window.convertToScreen($0.convert($0.bounds, to: nil))) }

      collect(window, into: &found, within: reach == .card ? own : .infinite, depth: 0)

      let sorted = found.sorted {
        (-($0.frame.midY / 12).rounded(), $0.frame.minX) < (-($1.frame.midY / 12).rounded(), $1.frame.minX)
      }

      guard reach == .sheet else { return sorted }

      return sorted.filter { !own.intersects($0.frame) } + sorted.filter { own.intersects($0.frame) }
    }

    private func shownFrame(of field: NSView, in window: NSWindow) -> CGRect {
      let shown = field.enclosingScrollView ?? field

      return window.convertToScreen(shown.convert(shown.bounds, to: nil))
    }

    private func collect(
      _ node: AnyObject, into found: inout [(stop: Stop, frame: CGRect)], within area: CGRect, depth: Int
    ) {
      guard depth < 60 else { return }

      for child in node.accessibilityChildren?() ?? [] {
        let element = child as AnyObject

        guard element.isAccessibilityHidden?() != true,
          element.accessibilitySubrole?().map(Self.windowButtons.contains) != true
        else { continue }

        let frame = element.accessibilityFrame?() ?? .null

        guard let role = element.accessibilityRole?(), VimControlRing.pressable.union(Self.adjustable).contains(role)
        else {
          let scrolls = element.accessibilityRole?() == .scrollArea && area.contains(frame)

          collect(element, into: &found, within: scrolls ? .infinite : area, depth: depth + 1)
          continue
        }

        if area.contains(frame), !frame.isEmpty, element.isAccessibilityEnabled?() != false {
          found.append((.control(element), frame))
        }
      }
    }

    private func views<Kind: NSView>(of kind: Kind.Type, in view: NSView?) -> [Kind] {
      guard let view, !view.isHidden else { return [] }

      return view.subviews.reduce(into: (view as? Kind).map { [$0] } ?? []) { $0 += views(of: kind, in: $1) }
    }
  }
#endif
