import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- an NSHostingView does not inherit the SwiftUI environment of the window it is added to
/// What a pane's page reads from the window, which a hosting view of its own doesn't inherit. Whether its window
/// can be seen it reads from the window it is in, which changes when the pane floats.
struct PaneEnvironment: ViewModifier {
  let app: AppModel
  let settings: SettingsModel
  let rerunSetup: RerunSetup?

  func body(content: Content) -> some View {
    content
      .followsWindowVisibility()
      .environment(settings)
      .environment(\.rerunSetup, rerunSetup)
      .environment(\.openURL, OpenURLAction { app.openLink($0) })
      .sceneRoot(app)
  }
}

struct PaneCanvas: NSViewRepresentable {
  let workspace: PaneWorkspace
  let models: [PaneID: PaneModel]
  let environment: PaneEnvironment
  @Environment(\.accessibilityReduceMotion) private var still

  func makeNSView(context: Context) -> PaneCanvasView {
    PaneCanvasView(store: .shared, environment: environment)
  }

  func updateNSView(_ canvas: PaneCanvasView, context: Context) {
    canvas.show(workspace, models: models, animated: PaneStore.shared.animates && !still)
  }
}

// oxlint-disable-next-line visor/comments -- AppKit asks every view in a window for a key equivalent
/// AppKit offers a ⌘ key to every view in the window, so a pane that isn't the focused one turns it down for the
/// page inside it.
final class PaneContainerView: NSView {
  let pane: PaneID
  let page: NSView
  weak var lastResponder: NSView?
  private let focused: () -> Bool

  init(pane: PaneID, page: NSView, focused: @escaping () -> Bool) {
    self.pane = pane
    self.page = page
    self.focused = focused
    super.init(frame: .zero)
    clipsToBounds = true
    page.autoresizingMask = [.width, .height]
    addSubview(page)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    focused() && super.performKeyEquivalent(with: event)
  }
}

final class PaneCanvasView: NSView {
  private let store: PaneStore
  private let environment: PaneEnvironment
  private var hosts: [PaneID: PaneContainerView] = [:]
  private var bars: [PaneDividerView] = []
  private var workspace: PaneWorkspace?
  private var run: PaneFrameRun?
  private var link: CADisplayLink?
  private var monitor: Any?
  private var wantsKeys: PaneID?
  private var laid = CGSize.zero
  private var recent: [String] = []

  init(store: PaneStore, environment: PaneEnvironment) {
    self.store = store
    self.environment = environment
    super.init(frame: .zero)
    store.canvas = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  isolated deinit {
    if let monitor { NSEvent.removeMonitor(monitor) }
  }

  override var isFlipped: Bool { true }

  var dividers: [PaneDivider] { bars.map(\.divider) }

  var holdsKeys: Bool {
    guard let responder = window?.firstResponder as? NSView else { return false }

    return responder.isDescendant(of: self)
  }

  func show(_ next: PaneWorkspace, models: [PaneID: PaneModel], animated: Bool) {
    let before = workspace
    let old = Dictionary(
      uniqueKeysWithValues: hosts.filter { $0.value.superview === self }.map { ($0.key, $0.value.frame) })

    workspace = next

    // oxlint-disable-next-line visor/comments -- an NSHostingView's toolbar items go where it was made to send them
    // A pane out in a window of its own is drawn there by a view made for that window, whose toolbar its page's
    // controls go in; the view made here would keep sending them to this window's.
    for (pane, host) in hosts where models[pane] == nil || store.floats(pane) || !keeps(pane, showing: next) {
      host.removeFromSuperview()
      hosts[pane] = nil
    }

    for pane in next.panes where hosts[pane] == nil {
      if let model = models[pane] { hosts[pane] = host(model) }
    }

    for (pane, host) in hosts {
      if !next.panes.contains(pane) {
        host.removeFromSuperview()
      } else if host.superview !== self {
        addSubview(host, positioned: .below, relativeTo: bars.first)
      }
    }

    layoutBars(next)

    let moved = before?.id == next.id && (before?.root != next.root || before?.maximized != next.maximized)

    if animated, moved, window != nil, !bounds.isEmpty {
      animate(next, from: old)
    } else {
      finish()
      place(next)
    }

    if let pane = wantsKeys, hosts[pane]?.superview === self {
      wantsKeys = nil
      giveKeys(to: pane)
    }
  }

  // oxlint-disable-next-line visor/comments -- a hidden NSHostingView keeps its whole SwiftUI tree alive
  /// A workspace left behind keeps its panes' views, pages and all, for as long as it is one of the last few
  /// shown. An older one's are let go, and made again from their models when it is shown.
  private func keeps(_ pane: PaneID, showing next: PaneWorkspace) -> Bool {
    recent = ([next.id] + recent.filter { $0 != next.id }).prefix(Self.kept).map(\.self)

    guard let home = store.workspaces.first(where: { $0.panes.contains(pane) }) else { return false }

    return recent.contains(home.id)
  }

  private static let kept = 4

  func rememberKeys() {
    guard let pane = workspace?.focused, let host = hosts[pane], let responder = window?.firstResponder as? NSView,
      responder.isDescendant(of: host)
    else { return }

    host.lastResponder = responder
  }

  func giveKeys(to pane: PaneID) {
    guard let window, let host = hosts[pane], host.superview === self else {
      wantsKeys = pane

      return
    }

    window.makeFirstResponder(host.lastResponder.flatMap { $0.window === window ? $0 : nil } ?? host.page)
  }

  override func layout() {
    super.layout()

    guard bounds.size != laid else { return }

    laid = bounds.size
    store.bounds = bounds

    guard let workspace else { return }

    finish()
    layoutBars(workspace)
    place(workspace)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if let monitor { NSEvent.removeMonitor(monitor) }

    monitor = nil

    guard window != nil else { return finish() }

    let watched: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown]

    monitor = NSEvent.addLocalMonitorForEvents(matching: watched) { [weak self] event in
      let taken = MainActor.assumeIsolated { self?.pressed(event) == true }

      return taken ? nil : event
    }
  }

  private func host(_ model: PaneModel) -> PaneContainerView {
    let page = NSHostingView(rootView: PaneRoot(model: model).modifier(environment))
    let pane = model.id

    page.sizingOptions = []
    page.safeAreaRegions = []
    // oxlint-disable-next-line visor/comments -- NSHostingView bridges toolbar items to its window by default
    // A docked pane's page keeps its controls in its own bar, so nothing of it goes to the window's toolbar.
    page.sceneBridgingOptions = []

    return PaneContainerView(pane: pane, page: page) { [weak store] in store?.shown.focused == pane }
  }

  func screenFrame(of pane: PaneID) -> CGRect? {
    guard let window, let host = hosts[pane], host.superview === self, !host.isHidden else { return nil }

    return window.convertToScreen(host.convert(host.bounds, to: nil))
  }

  private func frames(_ workspace: PaneWorkspace) -> [PaneID: CGRect] {
    guard let maximized = workspace.maximized else { return workspace.frames(in: bounds).panes }

    return [maximized: bounds]
  }

  private func place(_ workspace: PaneWorkspace) {
    let frames = frames(workspace)

    for pane in workspace.panes {
      guard let host = hosts[pane] else { continue }

      host.isHidden = frames[pane] == nil
      host.alphaValue = 1

      if let frame = frames[pane] { host.frame = frame }
    }

    for bar in bars { bar.isHidden = workspace.maximized != nil }
  }

  private func layoutBars(_ workspace: PaneWorkspace) {
    let dividers = workspace.frames(in: bounds).dividers

    if dividers.map(\.path) != bars.map(\.divider.path) || dividers.map(\.index) != bars.map(\.divider.index) {
      for bar in bars { bar.removeFromSuperview() }

      bars = dividers.map { PaneDividerView(divider: $0, store: store, canvas: self) }

      for bar in bars { addSubview(bar) }
    }

    for (bar, divider) in zip(bars, dividers) { bar.divider = divider }
  }

  // MARK: Motion

  private func animate(_ workspace: PaneWorkspace, from old: [PaneID: CGRect]) {
    finish()

    let targets = frames(workspace)
    var moves: [PaneFrameRun.Move] = []

    for (pane, target) in targets {
      guard let host = hosts[pane] else { continue }

      let arriving = old[pane] == nil || host.isHidden
      let start = old[pane].map { host.isHidden ? target : $0 } ?? Self.entry(of: target, among: old, targets)

      host.isHidden = false
      host.frame = start
      host.alphaValue = arriving ? 0 : 1
      moves.append(PaneFrameRun.Move(host: host, from: start, to: target, arriving: arriving))
    }

    for pane in workspace.panes where targets[pane] == nil { hosts[pane]?.isHidden = true }

    for bar in bars { bar.isHidden = true }

    run = PaneFrameRun(moves: moves, started: CACurrentMediaTime())
    link = displayLink(target: self, selector: #selector(tick))
    link?.add(to: .main, forMode: .common)
  }

  private static func entry(of target: CGRect, among old: [PaneID: CGRect], _ targets: [PaneID: CGRect]) -> CGRect {
    let middle = CGPoint(x: target.midX, y: target.midY)

    guard let (giver, was) = old.first(where: { $0.value.contains(middle) }), let now = targets[giver] else {
      return target
    }

    if target.minX >= now.maxX { return CGRect(x: was.maxX, y: was.minY, width: 0, height: was.height) }

    if target.minY >= now.maxY { return CGRect(x: was.minX, y: was.maxY, width: was.width, height: 0) }

    if target.maxX <= now.minX { return CGRect(x: was.minX, y: was.minY, width: 0, height: was.height) }

    return CGRect(x: was.minX, y: was.minY, width: was.width, height: 0)
  }

  @objc private func tick() {
    guard let run else { return }

    let part = min((CACurrentMediaTime() - run.started) / DeskMotion.panelDuration, 1)
    let eased = DeskMotion.panelCurve.value(at: part)

    for move in run.moves {
      move.host.frame = CGRect(
        x: move.from.minX + (move.to.minX - move.from.minX) * eased,
        y: move.from.minY + (move.to.minY - move.from.minY) * eased,
        width: move.from.width + (move.to.width - move.from.width) * eased,
        height: move.from.height + (move.to.height - move.from.height) * eased)

      if move.arriving { move.host.alphaValue = max(0, (part - 0.4) / 0.6) }
    }

    if part >= 1, let workspace {
      finish()
      place(workspace)
    }
  }

  private func finish() {
    link?.invalidate()
    link = nil
    run = nil
  }

  // MARK: Focus

  // oxlint-disable-next-line visor/comments -- an AppKit local monitor sees a click before the view under it
  /// The press reaches the monitor before the page, so the pane is the focused one by the time the click acts.
  private func pressed(_ event: NSEvent) -> Bool {
    if event.type == .keyDown {
      return (event.window === window || event.window is PaneWindow) && KeyChord(event).map(PaneKeys.second) == true
    }

    guard let window, event.window === window, let content = window.contentView, let workspace,
      let hit = content.hitTest(
        content.superview?.convert(event.locationInWindow, from: nil) ?? event.locationInWindow),
      let host = hosts.values.first(where: { hit.isDescendant(of: $0) })
    else { return false }

    let at = host.convert(event.locationInWindow, from: nil)

    if event.type == .otherMouseDown {
      guard event.buttonNumber == 2, at.y < PaneHeader.height else { return false }

      store.close(host.pane)

      return true
    }

    guard host.pane != workspace.focused else { return false }

    if at.y < PaneHeader.height, at.x > host.bounds.width - PaneHeader.buttonsWidth { return false }

    store.focus(host.pane, keys: false)

    DispatchQueue.main.async { [weak self] in
      if (window.firstResponder as? NSView)?.isDescendant(of: host) != true { self?.giveKeys(to: host.pane) }
    }

    return false
  }
}

private struct PaneFrameRun {
  struct Move {
    let host: PaneContainerView
    let from: CGRect
    let to: CGRect
    let arriving: Bool
  }

  let moves: [Move]
  let started: CFTimeInterval
}
