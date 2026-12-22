import AppKit
import Observation
import SwiftUI
import VisorKit

enum VimArea: Hashable, Sendable {
  case rail
  case sidebar
  case pane(PaneID)
  case content
  case inspector
  case drawer
  case popover
  case toolbar
}

@Observable
final class VimFocus {
  static let shared = VimFocus()

  private(set) var keyboardFocused = false
  private(set) var focusedArea: VimArea?
  private(set) var landed: VimArea?
  private(set) var focusedWindowID: Int?
  private(set) var revision = 0

  @ObservationIgnored private var pointerMonitor: Any?
  @ObservationIgnored private var observers: [Any] = []
  @ObservationIgnored private var anchors: [AnchorEntry] = []
  @ObservationIgnored private var synced: Synced?

  // oxlint-disable-next-line visor/comments -- readers of revision also read the key window's first responder, which nothing observes
  /// What the rings last saw of the key window's first responder; a key press that leaves it alone redraws nothing.
  private struct Synced: Equatable {
    let window: Int?
    let responder: ObjectIdentifier?
    let row: Int?
  }

  private struct AnchorEntry {
    let area: VimArea
    weak var view: NSView?
  }

  private init() {}

  var showsRing: Bool { landed != nil }

  func showsRing(in area: VimArea) -> Bool { landed == area && holdsCursor(in: area) }

  func holdsCursor(in area: VimArea) -> Bool {
    guard Keyboard.shared.preferences.vim, keyboardFocused, focusedArea == area else { return false }

    return TextVim.shared.activeEditorID == nil || TextVim.shared.activeIsPicker
  }

  // oxlint-disable-next-line visor/comments -- AppKit's first responder and table selection aren't observable
  /// Reads the window's first responder, which nothing observes, so it alone follows `revision`.
  func showsPaneBodyRing(for area: VimArea) -> Bool {
    _ = revision

    guard showsRing(in: area), TextVim.shared.activeEditorID == nil else { return false }

    guard let window = NSApp.keyWindow ?? PaneWindows.main else { return false }

    if let responder = window.firstResponder as? NSView {
      if responder is NSTextView || responder is NSTextField { return false }

      if let table = responder as? NSTableView, table.selectedRow >= 0 { return false }
    }

    return true
  }

  func isDimmed(_ area: VimArea) -> Bool {
    guard Keyboard.shared.preferences.vim, let landed else { return false }

    return landed != area
  }

  func start() {
    guard pointerMonitor == nil else { return }

    let watched: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel]

    pointerMonitor = NSEvent.addLocalMonitorForEvents(matching: watched) { [weak self] event in
      MainActor.assumeIsolated {
        if event.type == .scrollWheel {
          self?.liftLanding()
        } else {
          self?.pointerActed(in: event.window)
        }
      }

      return event
    }

    let center = NotificationCenter.default

    observers = [
      center.addObserver(forName: NSWindow.didBecomeKeyNotification, object: nil, queue: .main) { [weak self] note in
        let window = note.object as? NSWindow

        MainActor.assumeIsolated {
          self?.attachOverlay(to: window)
          self?.syncResponder(in: window)
        }
      },
      center.addObserver(forName: NSTableView.selectionDidChangeNotification, object: nil, queue: .main) {
        [weak self] note in
        let view = note.object as? NSView

        MainActor.assumeIsolated { self?.syncResponder(in: view?.window) }
      },
      center.addObserver(forName: NSControl.textDidBeginEditingNotification, object: nil, queue: .main) {
        [weak self] note in
        let view = note.object as? NSView

        MainActor.assumeIsolated {
          self?.attachOverlay(to: view?.window)
          self?.syncResponder(in: view?.window)
        }
      },
      center.addObserver(forName: NSControl.textDidEndEditingNotification, object: nil, queue: .main) {
        [weak self] note in
        let view = note.object as? NSView

        MainActor.assumeIsolated {
          TextVim.shared.didEndEditing(view)
          self?.syncResponder(in: view?.window)
        }
      },
      center.addObserver(forName: NSTextView.didChangeSelectionNotification, object: nil, queue: .main) { note in
        let editor = note.object as? NSTextView

        MainActor.assumeIsolated {
          // oxlint-disable-next-line visor/comments -- AppKit posts this for every text view, read-only ones too
          guard let editor, editor.window?.firstResponder === editor else { return }

          TextVim.shared.selectionDidChange(in: editor)
          VimWindowOverlay.refreshAll()
        }
      },
    ]

    for window in NSApp.windows { attachOverlay(to: window) }
  }

  func register(_ view: NSView, for area: VimArea) {
    anchors.removeAll { $0.view == nil || $0.view === view }
    anchors.append(AnchorEntry(area: area, view: view))
    attachOverlay(to: view.window)
  }

  func unregister(_ view: NSView) {
    anchors.removeAll { $0.view == nil || $0.view === view }
  }

  func anchorView(for area: VimArea, in window: NSWindow) -> NSView? {
    anchors.removeAll { $0.view == nil }

    return anchors.last { entry in
      guard entry.area == area, let view = entry.view else { return false }

      return view.window === window && !view.isHiddenOrHasHiddenAncestor && !view.bounds.isEmpty
    }?.view
  }

  func anchorFrame(for area: VimArea, in window: NSWindow) -> CGRect? {
    guard let view = anchorView(for: area, in: window) else { return nil }

    return view.convert(view.bounds, to: nil)
  }

  func area(of responder: NSResponder?, in window: NSWindow?) -> VimArea? {
    if let window, Self.isPopover(window) { return .popover }

    guard let target = Self.responderView(responder) else {
      if PaneStore.shared.chrome { return .pane(PaneStore.shared.shown.focused) }

      return .content
    }

    var current: NSView? = target

    while let view = current {
      if let marker = view as? VimAreaAnchorView { return marker.area }

      if let entry = anchors.last(where: { $0.view === view }) { return entry.area }

      if let container = view as? PaneContainerView { return .pane(container.pane) }

      current = view.superview
    }

    if let window, let resolved = geometricArea(of: target, in: window) { return resolved }

    if let window, PaneFocus.inSidebar(in: window) { return .sidebar }

    if PaneStore.shared.chrome { return .pane(PaneStore.shared.shown.focused) }

    return .content
  }

  private func geometricArea(of target: NSView, in window: NSWindow) -> VimArea? {
    anchors.removeAll { $0.view == nil }

    let frame = target.convert(target.bounds, to: nil)

    guard !frame.isEmpty else { return nil }

    let center = CGPoint(x: frame.midX, y: frame.midY)
    let matches = anchors.compactMap { entry -> (area: VimArea, size: CGFloat)? in
      guard let view = entry.view, view.window === window, !view.isHiddenOrHasHiddenAncestor else { return nil }

      let box = view.convert(view.bounds, to: nil)

      guard !box.isEmpty, box.contains(center) else { return nil }

      return (entry.area, box.width * box.height)
    }

    return matches.min(by: { $0.size < $1.size })?.area
  }

  func land(on area: VimArea, in window: NSWindow? = nil) {
    keyboardFocused = true
    focusedArea = area
    focusedWindowID = (window ?? NSApp.keyWindow ?? PaneWindows.main)?.windowNumber
    landed = Keyboard.shared.preferences.vim ? area : nil
    bump()
  }

  func liftLanding() {
    guard landed != nil else { return }

    landed = nil
    VimWindowOverlay.refreshAll()
  }

  func keyboardActed(in window: NSWindow?, lift: Bool = true) {
    if !keyboardFocused { keyboardFocused = true }

    if lift, landed != nil { landed = nil }

    attachOverlay(to: window)
    syncResponder(in: window)
  }

  func pointerActed(in window: NSWindow?) {
    keyboardFocused = false
    landed = nil
    attachOverlay(to: window)

    DispatchQueue.main.async { [weak self] in self?.syncResponder(in: window) }
  }

  func syncResponder(in given: NSWindow? = nil) {
    let window = given ?? NSApp.keyWindow ?? PaneWindows.main
    let responder = window?.firstResponder

    if focusedWindowID != window?.windowNumber { focusedWindowID = window?.windowNumber }

    TextVim.shared.syncFocus(responder, in: window)

    if let window, let resolved = area(of: responder, in: window), resolved != focusedArea { focusedArea = resolved }

    if !Keyboard.shared.preferences.vim, landed != nil { landed = nil }

    let now = Synced(
      window: window?.windowNumber, responder: responder.map(ObjectIdentifier.init),
      row: (responder as? NSTableView)?.selectedRow)

    guard now != synced else { return VimWindowOverlay.refreshAll() }

    synced = now
    bump()
  }

  func vimChanged(_ enabled: Bool) {
    if !enabled {
      landed = nil
      TextVim.shared.detach()
    } else {
      syncResponder(in: NSApp.keyWindow ?? PaneWindows.main)
    }

    bump()
  }

  func bump() {
    revision &+= 1
    VimWindowOverlay.refreshAll()
  }

  func attachOverlay(to window: NSWindow?) {
    guard let window else { return }

    VimWindowOverlay.attach(to: window)
  }

  private static func isPopover(_ window: NSWindow) -> Bool {
    window is ExtensionPopup || NSStringFromClass(type(of: window)).contains("Popover")
  }

  private static func responderView(_ responder: NSResponder?) -> NSView? {
    if let editor = responder as? NSTextView, editor.isFieldEditor, let field = editor.delegate as? NSView {
      return field
    }

    return responder as? NSView
  }
}

extension View {
  func vimArea(_ area: VimArea, dims: Bool = true) -> some View {
    modifier(VimAreaModifier(area: area, dims: dims))
  }

  func vimLandingDim(_ area: VimArea) -> some View {
    modifier(VimLandingDimModifier(area: area))
  }
}

extension EnvironmentValues {
  @Entry var vimArea: VimArea? = nil
}

private struct VimAreaModifier: ViewModifier {
  let area: VimArea
  let dims: Bool

  func body(content: Content) -> some View {
    content
      .background { VimAreaAnchor(area: area) }
      .environment(\.vimArea, area)
      .modifier(ConditionalDim(area: area, enabled: dims))
  }
}

private struct ConditionalDim: ViewModifier {
  let area: VimArea
  let enabled: Bool

  @ViewBuilder
  func body(content: Content) -> some View {
    if enabled { content.vimLandingDim(area) } else { content }
  }
}

private struct VimLandingDimModifier: ViewModifier {
  let area: VimArea
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    let dimmed = vimFocus.isDimmed(area)
    let landing = VimLanding.shared

    content
      .opacity(dimmed ? landing.opacity : 1)
      .animation(still ? nil : .easeInOut(duration: landing.duration), value: dimmed)
  }
}

private struct VimAreaAnchor: NSViewRepresentable {
  let area: VimArea
  @Environment(VimFocus.self) private var vimFocus

  func makeNSView(context: Context) -> VimAreaAnchorView { VimAreaAnchorView(area: area, focus: vimFocus) }

  func updateNSView(_ view: VimAreaAnchorView, context: Context) { view.setArea(area) }
}

final class VimAreaAnchorView: NSView {
  private(set) var area: VimArea
  private let focus: VimFocus

  init(area: VimArea, focus: VimFocus) {
    self.area = area
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  func setArea(_ next: VimArea) {
    guard next != area else { return }

    area = next

    if window != nil { focus.register(self, for: area) }
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      focus.register(self, for: area)
    } else {
      focus.unregister(self)
    }
  }
}
