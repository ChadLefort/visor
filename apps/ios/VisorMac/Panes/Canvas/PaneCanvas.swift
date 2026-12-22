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
    canvas.show(workspace, models: models, animated: PaneStore.shared.animates && !still)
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
  var link: CADisplayLink?
  var dragLink: CADisplayLink?
  var liveDrag: PaneLiveDividerDrag?
  var reflowTask: Task<Void, Never>?
  private var monitor: Any?
  private var wantsKeys: PaneID?
  private var laid = CGSize.zero
  private var recent: [String] = []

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
    reflowTask?.cancel()
    dragLink?.invalidate()
    link?.invalidate()

    if let monitor { NSEvent.removeMonitor(monitor) }
  }

  override var isFlipped: Bool { true }

  var dividers: [PaneDivider] { bars.map(\.divider) }

  #if DEBUG
    var dividerViews: [PaneDividerView] { bars }
  #endif

  var holdsKeys: Bool {
    guard let responder = window?.firstResponder as? NSView else { return false }

    return responder.isDescendant(of: self)
  }

  func show(_ next: PaneWorkspace, models: [PaneID: PaneModel], animated: Bool) {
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

    if sameStructure, run != nil {
      workspace = next

      if let pane = wantsKeys, hosts[pane]?.superview === self {
        wantsKeys = nil
        giveKeys(to: pane)
      }

      return
    }

    let old = Dictionary(
      uniqueKeysWithValues: hosts.filter { $0.value.superview === self && !$0.value.isHidden }
        .map { ($0.key, $0.value.visualFrame) })

    workspace = next
    recent = ([next.id] + recent.filter { $0 != next.id }).prefix(Self.kept).map(\.self)

    var departing: [PaneContainerView] = []

    // oxlint-disable-next-line visor/comments -- an NSHostingView's toolbar items go where it was made to send them
    // A pane out in a window of its own is drawn there by a view made for that window, whose toolbar its page's
    // controls go in; the view made here would keep sending them to this window's.
    for (pane, host) in hosts
    where models[pane] !== host.model || store.floats(pane) || !keeps(pane) {
      hosts[pane] = nil

      if animated, before?.id == next.id, models[pane] == nil, host.superview === self, !host.isHidden {
        departing.append(host)
      } else {
        host.removeFromSuperview()
      }
    }

    for pane in next.panes where hosts[pane] == nil {
      if let model = models[pane] { hosts[pane] = host(model) }
    }

    for (pane, host) in hosts {
      if !next.panes.contains(pane) {
        host.removeFromSuperview()
      } else if host.superview !== self {
        addSubview(host, positioned: .below, relativeTo: bars.first ?? borderView)
      }
    }

    layoutBars(next)

    let switched = before != nil && before?.id != next.id
    let moved = before?.id == next.id && (before?.root != next.root || before?.maximized != next.maximized)

    if animated, switched || moved, window != nil, !bounds.isEmpty {
      animate(next, from: old, departing: departing, switched: switched)
    } else {
      for host in departing { host.removeFromSuperview() }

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
  private func keeps(_ pane: PaneID) -> Bool {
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

    if host.model?.showsLiveTerminal == true,
      let terminal = Self.terminal(in: host, activeOnly: true) ?? Self.terminal(in: host, activeOnly: false),
      window.makeFirstResponder(terminal)
    {
      return
    }

    if let previous = host.lastResponder, previous.window === window, previous.isDescendant(of: host),
      !previous.isHiddenOrHasHiddenAncestor, window.makeFirstResponder(previous)
    {
      return
    }

    if let session = host.model?.browserPane?.session,
      let page = BrowserFocus.shownPage(of: session, in: window), window.makeFirstResponder(page)
    {
      return
    }

    if !window.makeFirstResponder(host.page) { window.makeFirstResponder(host) }
  }

  private static func terminal(in view: NSView, activeOnly: Bool) -> TerminalCanvas? {
    if let canvas = view as? TerminalCanvas, !activeOnly || canvas.wantsKeys { return canvas }

    for child in view.subviews {
      if let found = terminal(in: child, activeOnly: activeOnly) { return found }
    }

    return nil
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

    finish()
    layoutBars(workspace)
    place(workspace)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if let monitor { NSEvent.removeMonitor(monitor) }

    monitor = nil

    guard window != nil else {
      endDividerDrag()

      return finish()
    }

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

    return PaneContainerView(model: model, page: page) { [weak store] in store?.shown.focused == pane }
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

    for pane in workspace.panes {
      guard let host = hosts[pane] else { continue }

      let hidden = frames[pane] == nil

      if host.isHidden != hidden { host.isHidden = hidden }

      if host.alphaValue != 1 { host.alphaValue = 1 }

      if host.layer?.opacity != 1 { host.layer?.opacity = 1 }

      if let frame = frames[pane], host.frame != frame { host.frame = frame }
    }

    let hideBars = workspace.maximized != nil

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
