import AppKit
import QuartzCore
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
    canvas.show(workspace, models: models, animated: !still)
  }

  // oxlint-disable-next-line visor/comments -- AppKit adds up the constraints of every page to find a view's own size
  /// The canvas takes the space it is given. Without an answer AppKit goes through every pane's page for one.
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: PaneCanvasView, context: Context) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }
}

final class PaneCanvasView: NSView {
  let store: PaneStore
  private let environment: PaneEnvironment
  let backdropView = PaneLayerStageView()
  let borderView = PaneLayerStageView()
  private let dividerOverlay = PaneDividerOverlayView()
  var hosts: [PaneID: PaneContainerView] = [:]
  var bars: [PaneDividerView] = []
  var workspace: PaneWorkspace?
  var run: PaneFrameRun?
  var turn: PaneCanvasTurn?
  var link: CADisplayLink?
  var dragLink: CADisplayLink?
  var liveDrag: PaneLiveDividerDrag?
  var pace = PanePace()
  private var monitor: Any?
  private var wantsKeys: PaneID?
  private(set) lazy var keyHold = PaneKeyHold(self)
  private var laid = CGSize.zero

  init(store: PaneStore, environment: PaneEnvironment) {
    self.store = store
    self.environment = environment
    super.init(frame: .zero)
    wantsLayer = true
    backdropView.autoresizingMask = [.width, .height]
    borderView.autoresizingMask = [.width, .height]
    dividerOverlay.autoresizingMask = [.width, .height]
    backdropView.layer?.zPosition = -1
    borderView.layer?.zPosition = 2
    dividerOverlay.layer?.zPosition = 3
    addSubview(backdropView)
    addSubview(borderView)
    addSubview(dividerOverlay)
    PaneDividerOverlay.shared.onMarkChange = { [weak self] mark in self?.dividerOverlay.update(mark) }
    dividerOverlay.update(PaneDividerOverlay.shared.mark)
    store.canvas = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  isolated deinit {
    PaneDividerOverlay.shared.onMarkChange = nil
    dragLink?.invalidate()
    link?.invalidate()

    if let monitor { NSEvent.removeMonitor(monitor) }
  }

  override var isFlipped: Bool { true }

  var dividers: [PaneDivider] { bars.map(\.divider) }

  var holdsKeys: Bool { keyed(in: self) != nil }

  func holdsKeys(_ pane: PaneID) -> Bool { hosts[pane].flatMap(keyed) != nil }

  private func keyed(in view: NSView) -> NSView? {
    guard let responder = window?.firstResponder as? NSView, responder.isDescendant(of: view) else { return nil }

    return responder
  }

  func show(_ next: PaneWorkspace, models: [PaneID: PaneModel], animated: Bool) {
    defer { store.followBar() }

    let before = workspace
    let hostsMatch = next.panes.allSatisfy { pane in
      hosts[pane]?.model === models[pane] && hosts[pane]?.superview === self && !store.floats(pane)
    }

    if let before, before == next, liveDrag == nil, hostsMatch {
      if let pane = wantsKeys, hosts[pane]?.superview === self {
        wantsKeys = nil
        giveKeys(to: pane)
      }

      return
    }

    let sameStructure =
      before?.id == next.id && before?.root == next.root && before?.maximized == next.maximized && hostsMatch

    if sameStructure, run != nil || turn != nil {
      workspace = next

      if let pane = wantsKeys, hosts[pane]?.superview === self {
        wantsKeys = nil
        giveKeys(to: pane)
      }

      return
    }

    let turns = before.map { $0.id != next.id } == true && seen && !bounds.isEmpty
    var onScreen: [PaneContainerView] = []

    if turns, let before { onScreen = takeShown(of: before) } else if turn != nil { finish() }

    let leaving = onScreen.filter { !next.panes.contains($0.pane) || models[$0.pane] !== $0.model }

    let old = Dictionary(
      uniqueKeysWithValues: hosts.filter {
        $0.value.superview === self && !$0.value.isHidden && before?.panes.contains($0.key) == true
      }
      .map { ($0.key, $0.value.visualFrame) })

    workspace = next

    let tabbed = Set(store.workspaces.flatMap(\.panes))
    var departing: [PaneContainerView] = []

    // oxlint-disable-next-line visor/comments -- a hidden NSHostingView keeps its whole SwiftUI tree alive
    // A tab left behind keeps its panes' pages, so going back to it builds nothing.
    for (pane, host) in hosts where models[pane] !== host.model || !tabbed.contains(pane) {
      hosts[pane] = nil

      if leaving.contains(host) { continue }

      if animated, before?.id == next.id, models[pane] == nil, host.superview === self, !host.isHidden {
        departing.append(host)
      } else {
        remove(host)
      }
    }

    for pane in next.panes where hosts[pane] == nil {
      if let model = models[pane] { hosts[pane] = host(model) }
    }

    // oxlint-disable-next-line visor/comments -- AppKit ends a gesture whose view leaves the window
    // A pane dragged onto another tab stays in the window unseen until it is let go, so its drag goes on.
    let dragged = PaneDrag.shared.item?.pane

    for (pane, host) in hosts where !leaving.contains(host) {
      if !next.panes.contains(pane) {
        if pane == dragged, host.superview === self { host.alphaValue = 0 } else { host.removeFromSuperview() }
      } else if host.superview !== self {
        addSubview(host, positioned: .below, relativeTo: bars.first ?? borderView)
      }
    }

    layoutBars(next)

    let moved = before?.id == next.id && (before?.root != next.root || before?.maximized != next.maximized)
    let arrives = before.map { !Set(next.panes).isSubset(of: $0.panes) } ?? true

    if turns {
      turn(to: next, leaving: leaving, carries: leaving.count < onScreen.count)
    } else if animated, moved, !arrives, window != nil, !bounds.isEmpty {
      // oxlint-disable-next-line visor/comments -- the first pass of a new hosting view or Chromium page can hold the main thread for several frames
      // A new pane stands in its place at its full size from its first frame, so only panes that were there glide.
      animate(next, from: old, departing: departing)
    } else {
      for host in departing { remove(host) }

      finish()
      place(next)
    }

    if let pane = wantsKeys, hosts[pane]?.superview === self {
      wantsKeys = nil
      giveKeys(to: pane)
    }
  }

  func releaseDragged() {
    guard let workspace else { return }

    for (pane, host) in hosts where host.superview === self && !workspace.panes.contains(pane) && !leaves(host) {
      host.removeFromSuperview()
    }
  }

  func rememberKeys() {
    guard let pane = workspace?.focused, let host = hosts[pane], let responder = keyed(in: host) else { return }

    host.lastResponder = responder
  }

  func giveKeys(to pane: PaneID) {
    guard let window, let host = hosts[pane], host.superview === self, workspace?.panes.contains(pane) == true else {
      wantsKeys = pane
      keyHold.start(for: pane)

      return
    }

    if !host.page.takeKeys(for: host.model, last: host.lastResponder) { window.makeFirstResponder(host) }
  }

  func forgetKeys(of pane: PaneID) { hosts[pane]?.lastResponder = nil }

  /// Lets go of a pane's page for the window its pane moves to.
  func handOver(_ pane: PaneID) -> PaneHandedPage? {
    guard window != nil, let host = hosts[pane], host.model === store.models[pane] else { return nil }

    endDividerDrag()
    finish()
    hosts[pane] = nil
    host.removeFromSuperview()
    host.page.removeFromSuperview()

    return PaneHandedPage(page: host.page, responder: host.lastResponder)
  }

  override func layout() {
    super.layout()

    guard bounds.size != laid else { return }

    laid = bounds.size
    store.bounds = bounds
    backdropView.frame = bounds
    borderView.frame = bounds
    dividerOverlay.frame = bounds

    guard let workspace else { return }

    if turn == nil { finish() }

    layoutBars(workspace)
    place(workspace)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if let monitor { NSEvent.removeMonitor(monitor) }

    monitor = nil

    guard window != nil else {
      endDividerDrag()
      finish()
      store.followBar()

      return store.leaveAll()
    }

    let watched: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown]

    monitor = NSEvent.addLocalMonitorForEvents(matching: watched) { [weak self] event in
      let taken = MainActor.assumeIsolated { self?.pressed(event) == true }

      return taken ? nil : event
    }
  }

  // oxlint-disable-next-line visor/comments -- a display link stands still while its window can't be seen
  var seen: Bool { window?.occlusionState.contains(.visible) == true }

  private func host(_ model: PaneModel) -> PaneContainerView {
    let pane = model.id
    let handed = PaneWindows.shared.handBack(pane)
    let page = handed?.page ?? PanePageView(model, in: environment)

    page.settle(floating: false)

    let host = PaneContainerView(model: model, page: page) { [weak store] in store?.shown.focused == pane }

    host.lastResponder = handed?.responder

    return host
  }

  func shows(_ pane: PaneID) -> Bool {
    guard window != nil, let host = hosts[pane] else { return false }

    return host.superview === self && !host.isHidden
  }

  func screenFrame(of pane: PaneID) -> CGRect? {
    guard let window, let host = hosts[pane], host.superview === self, !host.isHidden else { return nil }

    return window.convertToScreen(host.convert(host.bounds, to: nil))
  }

  func frames(_ workspace: PaneWorkspace) -> [PaneID: CGRect] {
    guard let maximized = workspace.maximized else { return workspace.frames(in: bounds).panes }

    return [maximized: bounds]
  }

  func place(_ workspace: PaneWorkspace) {
    let frames = frames(workspace)
    let opacity: Float = opening ? 0 : 1

    for pane in workspace.panes {
      guard let host = hosts[pane] else { continue }

      let hidden = frames[pane] == nil

      if host.isHidden != hidden { host.isHidden = hidden }

      if host.alphaValue != 1 { host.alphaValue = 1 }

      if host.layer?.opacity != opacity { host.layer?.opacity = opacity }

      if let frame = frames[pane], host.frame != frame { host.frame = frame }
    }

    let hideBars = workspace.maximized != nil || opening

    for bar in bars where bar.isHidden != hideBars { bar.isHidden = hideBars }
  }

  private func layoutBars(_ workspace: PaneWorkspace) {
    let dividers = workspace.frames(in: bounds).dividers

    if dividers.map(\.path) != bars.map(\.divider.path) || dividers.map(\.index) != bars.map(\.divider.index) {
      for bar in bars { bar.removeFromSuperview() }

      bars = dividers.map { PaneDividerView(divider: $0, store: store, canvas: self) }

      for bar in bars { addSubview(bar, positioned: .below, relativeTo: borderView) }
    }

    for (bar, divider) in zip(bars, dividers) where bar.divider != divider { bar.divider = divider }
  }

  // MARK: Focus

  // oxlint-disable-next-line visor/comments -- an AppKit local monitor sees a click before the view under it
  /// The press reaches the monitor before the page, so the pane is the focused one by the time the click acts.
  private func pressed(_ event: NSEvent) -> Bool {
    if event.type == .keyDown {
      return (event.window === window || event.window is PaneWindow) && KeyChord(event).map(PaneKeys.answers) == true
    }

    guard let window, event.window === window, window.attachedSheet == nil, !store.app.paletteOpen,
      !Keyboard.shared.guideOpen, !PaneMap.shared.open, let content = window.contentView, let workspace,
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

    if at.y < PaneHeader.height, at.x > host.bounds.width - PaneHeader.buttonsWidth { return false }

    if host.pane != workspace.focused {
      store.focus(host.pane, keys: false)
    } else if holdsKeys {
      return false
    }

    DispatchQueue.main.async { [weak self] in
      if (window.firstResponder as? NSView)?.isDescendant(of: host) != true { self?.giveKeys(to: host.pane) }
    }

    return false
  }
}
