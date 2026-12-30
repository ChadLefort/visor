import AppKit
import Observation
import VisorKit

struct PaneDividerMark: Equatable {
  let frame: CGRect
  let axis: PaneAxis
  let dragging: Bool
  let leading: Int
}

@Observable
final class PaneStore {
  static let shared = PaneStore(app: .shared)

  let app: AppModel
  var workspaces: [PaneWorkspace] { didSet { changed() } }
  var shownID: String { didSet { changed() } }
  private(set) var bar: PaneBar
  // oxlint-disable-next-line visor/comments -- Observation invalidates every reader of a property on any write, so this is kept apart from the shares and a divider drag redraws only the panes
  private(set) var outline: PaneOutline
  var models: [PaneID: PaneModel]
  private(set) var active: PaneModel
  var floating: [FloatingPane] = []
  var keyed: PaneID?
  var closing: PaneClosing?
  var closed: [PaneClosed] = []
  var leaving: [PaneID: PaneLeaving] = [:]
  var dropTab: String?
  var renamingTab: String?
  var vimJumped: PaneID?
  @ObservationIgnored private var opensTab = false
  @ObservationIgnored var bounds = CGRect.zero { didSet { reshape() } }
  var area = CGRect.zero
  @ObservationIgnored weak var canvas: PaneCanvasView?
  @ObservationIgnored private(set) lazy var keyHold = PaneKeyHold(self)
  @ObservationIgnored var restoredOrigin: String?
  @ObservationIgnored private var jumpFlash: Task<Void, Never>?

  init(app: AppModel) {
    let first = PaneModel(navigation: app.navigation, showing: .page)
    let workspace = PaneWorkspace(pane: first.id)

    self.app = app
    workspaces = [workspace]
    shownID = workspace.id
    bar = PaneBar(workspaces: [workspace], shownID: workspace.id)
    outline = PaneOutline([workspace], showing: workspace.id, in: .zero)
    models = [first.id: first]
    active = first
    app.switchVisor = { [weak self] in self?.switchVisor(showing: $0) }
  }

  struct PaneOutline: Equatable {
    struct Tab: Equatable {
      let id: String
      let name: String
      let panes: [PaneID]
      let focused: PaneID
      let recent: [PaneID]
      let maximized: PaneID?

      init(_ workspace: PaneWorkspace) {
        id = workspace.id
        name = workspace.name
        panes = workspace.panes
        focused = workspace.focused
        recent = workspace.focusOrder + workspace.panes.filter { !workspace.focusOrder.contains($0) }
        maximized = workspace.maximized
      }
    }

    let tabs: [Tab]
    let shown: Tab
    let splits: Set<PaneSide>
    let neighbors: [PaneSide: PaneID]

    init(_ workspaces: [PaneWorkspace], showing id: String, in bounds: CGRect) {
      let workspace = workspaces.first { $0.id == id } ?? workspaces[0]
      let frames = workspace.frames(in: bounds)

      tabs = workspaces.map(Tab.init)
      shown = Tab(workspace)
      splits = Set(
        PaneSide.allCases.filter { workspace.splitting(workspace.focused, $0, new: PaneID(), in: bounds) != nil })
      neighbors = PaneSide.allCases.reduce(into: [:]) { found, side in
        found[side] = frames.neighbor(of: workspace.focused, side, recent: workspace.focusOrder)
      }
    }
  }

  struct PaneBar: Equatable {
    let workspaces: [PaneWorkspace]
    let shownID: String

    var shown: PaneWorkspace { workspaces.first { $0.id == shownID } ?? workspaces[0] }

    func number(of tab: String) -> Int { (workspaces.firstIndex { $0.id == tab } ?? 0) + 1 }
  }

  private func changed() {
    reshape()
    followBar()
  }

  func openTab(_ open: () -> Void) {
    opensTab = true
    open()
    opensTab = false
    followBar()
  }

  func followBar() {
    guard !opensTab else { return }

    if let canvas, canvas.window != nil {
      guard workspaces.contains(where: { $0.id == shownID }) else { return }

      guard canvas.tabOnScreen == shownID || canvas.turnsAtOnce(to: shown) else { return }
    }

    let next = PaneBar(workspaces: workspaces, shownID: shownID)

    if next != bar { bar = next }
  }

  private func reshape() {
    let next = PaneOutline(workspaces, showing: shownID, in: bounds)

    if next != outline { outline = next }
  }

  struct SidebarState: Equatable {
    let place: Place
    let path: [Route]

    var settings: Bool { path.last == .settings }
  }

  var shown: PaneWorkspace { workspaces.first { $0.id == shownID } ?? workspaces[0] }

  var docked: PaneModel { models[outline.shown.focused] ?? active }

  var shownConversation: String? {
    let navigation = docked.navigation

    guard case .conversation(let key)? = navigation.paths[navigation.shown(among: app.tabs)]?.last else { return nil }

    return key
  }

  var sidebar: SidebarState {
    guard let page = sidebarPage else { return SidebarState(place: .home, path: []) }

    let place = page.navigation.shown(among: app.tabs)

    return SidebarState(place: place, path: page.navigation.paths[place] ?? [])
  }

  private var sidebarPage: PaneModel? {
    let model = docked.tools.flatMap { floats($0.browser) ? nil : models[$0.browser] } ?? docked
    let recent = outline.shown.recent.lazy.compactMap { self.models[$0] }

    return ([model, companion(of: model)].compactMap(\.self) + recent).first(where: \.isPage)
  }

  func ownsSidebar(_ pane: PaneModel?) -> Bool {
    guard let pane else { return true }

    return !floats(pane.id)
  }

  var chrome: Bool {
    outline.tabs.count > 1 || outline.shown.panes.count > 1
      || models[outline.shown.focused].map { !$0.isPage || $0.replacing } == true
  }

  var count: String {
    let panes = bar.shown.panes.count

    return panes == 1 ? "1 pane" : "\(panes) panes"
  }

  var countLine: String {
    let panes = bar.shown.panes
    let base: String

    if let maximized = bar.shown.maximized, let at = panes.firstIndex(of: maximized) {
      base = "\(at + 1) of \(panes.count), maximized"
    } else {
      base = count
    }

    return floating.isEmpty ? base : "\(base) · \(floating.count) floating"
  }

  func focus(_ pane: PaneID, keys: Bool = true) {
    guard shown.panes.contains(pane), let model = models[pane] else { return }

    if shown.focused != pane { canvas?.rememberKeys() }

    update { $0.focus(pane) }

    guard keyed == nil else { return }

    activate(model)

    guard keys, !PaneMap.shared.open else { return }

    if let canvas {
      canvas.giveKeys(to: pane)
    } else if chrome {
      keyHold.start(for: pane, in: PaneWindows.main)
    }
  }

  func jump(_ pane: PaneID) {
    TextVim.shared.landNormal(in: canvas?.window) {
      focus(pane)
      PaneFocus.focusPaneBody(pane, in: canvas?.window)
    }
    VimFocus.shared.land(on: .pane(pane), in: canvas?.window)
    BrowserFocus.arrive(in: canvas?.window)
    jumpFlash?.cancel()
    vimJumped = pane
    jumpFlash = Task {
      try? await Task.sleep(for: .milliseconds(300))

      if !Task.isCancelled, vimJumped == pane { vimJumped = nil }
    }
  }

  func canSplit(_ side: PaneSide, from pane: PaneID? = nil) -> Bool {
    guard let pane, pane != outline.shown.focused else { return outline.splits.contains(side) }

    return shown.splitting(pane, side, new: PaneID(), in: bounds) != nil
  }

  func split(_ side: PaneSide, from pane: PaneID? = nil) {
    let target = pane ?? shown.focused

    if pane == nil, let model = models[target], let origin = model.origin, shown.panes.contains(origin.pane) {
      return place(model, beside: origin.pane, side)
    }

    guard open(side, beside: target) != nil else { return NSSound.beep() }

    say("Split \(side.axis == .row ? "right" : "down"). New pane, \(place(of: shown.focused)).")
  }

  func open(_ side: PaneSide, beside target: PaneID, share: Double = 0.5, focusing: Bool = true) -> PaneID? {
    guard let home = workspaces.first(where: { $0.panes.contains(target) }) else { return nil }

    let new = PaneModel(showing: .empty)

    guard var next = home.splitting(target, side, share: share, new: new.id, in: bounds) else { return nil }

    if !focusing { next.focus(home.focused) }

    new.origin = PaneModel.Origin(pane: target, side: side, before: home)
    models[new.id] = new
    set(next)

    if next.id == shownID { focus(next.focused, keys: focusing) }

    return new.id
  }

  func open(along side: PaneSide) -> PaneID? {
    let new = PaneModel(showing: .empty)

    guard let next = shown.splittingRoot(side, new: new.id, in: bounds) else { return nil }

    models[new.id] = new
    set(next)
    focus(new.id)

    return new.id
  }

  func close(_ pane: PaneID? = nil, endingProgram: Bool = false) {
    let target = pane ?? shown.focused

    guard endingProgram || !asks(.pane(target), about: [target], at: target) else { return }

    closing = nil

    if floats(target) { return closeFloating(target) }

    guard shown.panes.count > 1 else {
      if workspaces.count > 1 {
        closeTab(shownID, endingProgram: true)
      } else if let model = models[target], !model.isPage {
        model.show([], among: app.tabs)
      } else {
        NSSound.beep()
      }

      return
    }

    let number = number(of: target) ?? 0

    remember(target, of: shown)
    update { _ = $0.close(target) }
    drop([target])
    focus(shown.focused)
    say(
      "Pane \(number) closed. \(models[shown.focused].map { app.face(of: $0).title } ?? ""), \(place(of: shown.focused))."
    )
  }

  func canChangeContent(_ pane: PaneID? = nil) -> Bool {
    guard let model = models[pane ?? keyed ?? shown.focused], !model.replacing else { return false }

    if case .empty = model.showing { return false }

    return true
  }

  func changeContent(_ pane: PaneID? = nil) {
    let target = pane ?? keyed ?? shown.focused

    guard canChangeContent(target), let model = models[target] else { return NSSound.beep() }

    if !floats(target) { focus(target, keys: false) }

    model.replacing = true
    say("Change pane content. Pick what goes in this pane, or press Escape to keep it.")
  }

  func keepContent(_ pane: PaneID) {
    guard let model = models[pane], model.replacing else { return }

    model.replacing = false

    if !floats(pane) { focus(pane) }
  }

  func take(_ model: PaneModel, _ choice: () -> Void) {
    model.take(choice, calling: PaneModel.Held(face: app.face(of: model), tab: automaticName(of: model)))
  }

  func arrive(_ pane: PaneID) {
    guard let model = models[pane], model.arriving else { return }

    model.settle()

    if shown.focused == pane { focus(pane) }
  }

  func closeOthers(_ pane: PaneID, endingProgram: Bool = false) {
    let others = shown.panes.filter { $0 != pane }

    guard endingProgram || !asks(.others(pane), about: others, at: pane) else { return }

    closing = nil

    for other in others { remember(other, of: shown) }

    update { workspace in
      for other in others { _ = workspace.close(other) }
    }
    drop(others)
    focus(pane)
  }

  func focusStep(_ by: Int) {
    let panes = shown.panes

    guard panes.count > 1, let at = panes.firstIndex(of: shown.focused) else { return }

    focus(panes[(at + by + panes.count) % panes.count])
  }

  func focusOther() {
    if let other = shown.focusOrder.dropFirst().first { focus(other) }
  }

  func neighbor(_ side: PaneSide) -> PaneID? { outline.neighbors[side] }

  func toggleMaximized(_ pane: PaneID? = nil, keys: Bool = true) {
    guard shown.panes.count > 1 else { return }

    update { $0.toggleMaximized(pane ?? $0.focused) }
    focus(shown.focused, keys: keys && canvas?.holdsKeys(shown.focused) != true)
    Haptics.levelChange()
    say(shown.maximized == nil ? "Restored." : "Maximized.")
  }

  func resize(_ divider: PaneDivider, to share: Double) { update { $0.resize(divider, to: share) } }

  func evenAll() { update { $0.evenAll() } }

  func fill(_ pane: PaneID, with routes: [Route]) {
    guard case .editor(let directory, let file, let line) = routes.last, Array(routes.dropLast()) == Place.code.path
    else {
      models[pane]?.show(routes, among: app.tabs)
      return
    }

    models[pane]?.show(Place.code.path, among: app.tabs)

    Task { await CodeSession.of(pane).show(directory, file: file, line: line, client: app.client) }
  }

  func number(of pane: PaneID) -> Int? { shown.panes.firstIndex(of: pane).map { $0 + 1 } }

  func place(of pane: PaneID) -> String {
    number(of: pane).map { "\($0) of \(shown.panes.count)" } ?? "in its own window"
  }

  func say(_ words: String) {
    guard NSWorkspace.shared.isVoiceOverEnabled else { return }

    NSAccessibility.post(
      element: NSApp as Any, notification: .announcementRequested,
      userInfo: [.announcement: words, .priority: NSAccessibilityPriorityLevel.medium.rawValue])
  }

  private func place(_ model: PaneModel, beside origin: PaneID, _ side: PaneSide) {
    var without = shown

    guard model.origin?.side != side, without.close(model.id),
      let next = without.splitting(origin, side, new: model.id, in: bounds)
    else { return }

    model.origin = PaneModel.Origin(pane: origin, side: side)
    set(next)
    focus(model.id)
  }

  func activate(_ model: PaneModel) {
    active = model

    if app.navigation !== model.navigation { app.navigation = model.navigation }
  }

  func set(_ workspace: PaneWorkspace) {
    guard let at = workspaces.firstIndex(where: { $0.id == workspace.id }) else { return }

    workspaces[at] = workspace
  }

  func update(_ change: (inout PaneWorkspace) -> Void) {
    guard let at = workspaces.firstIndex(where: { $0.id == shownID }) else { return }

    change(&workspaces[at])
  }
}
