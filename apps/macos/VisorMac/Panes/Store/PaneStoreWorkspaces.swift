import AppKit
import VisorKit

extension PaneStore {
  func newTab(_ model: PaneModel = PaneModel(showing: .empty), showing: Bool = true) -> PaneID? {
    guard workspaces.count < PaneLimits.shared.workspaces else { return nil }

    let workspace = PaneWorkspace(pane: model.id)

    models[model.id] = model
    openTab {
      workspaces.append(workspace)

      if showing { show(workspace.id) }
    }

    return model.id
  }

  func duplicate(_ workspace: String) {
    guard workspaces.count < PaneLimits.shared.workspaces,
      let at = workspaces.firstIndex(where: { $0.id == workspace }),
      let source = workspaces[at].without(Set(workspaces[at].panes.filter { models[$0]?.content == nil }))
    else { return NSSound.beep() }

    var copies: [PaneID: PaneID] = [:]

    for pane in source.panes {
      let copy = PaneModel(id: PaneID(), content: models[pane]?.content?.fresh ?? .empty)

      copies[pane] = copy.id
      models[copy.id] = copy
    }

    let name = source.name.isEmpty ? "" : "\(source.name) copy"
    let root = Self.copied(source.root, copies)

    guard let made = PaneWorkspace(name: name, root: root, focused: copies[source.focused]) else {
      return drop(Array(copies.values))
    }

    openTab {
      workspaces.insert(made, at: at + 1)
      show(made.id)
    }
  }

  func show(_ workspace: String) {
    guard workspaces.contains(where: { $0.id == workspace }) else { return }

    canvas?.rememberKeys()
    shownID = workspace
    focus(shown.focused, keys: !PaneMap.shared.open)
  }

  func showTab(_ number: Int) {
    if workspaces.indices.contains(number - 1) { show(workspaces[number - 1].id) }
  }

  func stepTab(_ by: Int) {
    guard workspaces.count > 1, let at = workspaces.firstIndex(where: { $0.id == shownID }) else { return }

    show(workspaces[(at + by + workspaces.count) % workspaces.count].id)
  }

  func closeTab(_ workspace: String, endingProgram: Bool = false) {
    guard workspaces.count > 1, let at = workspaces.firstIndex(where: { $0.id == workspace }) else {
      return NSSound.beep()
    }

    guard endingProgram || !asks(.workspace(workspace), about: workspaces[at].panes, at: shown.focused) else { return }

    closing = nil

    let closed = workspaces.remove(at: at)

    for pane in closed.panes { remember(pane, of: closed) }

    drop(closed.panes)

    if shownID == workspace { shownID = workspaces[max(at - 1, 0)].id }

    focus(shown.focused)
  }

  func closeOtherTabs(_ workspace: String, endingProgram: Bool = false) {
    let others = workspaces.filter { $0.id != workspace }

    guard !others.isEmpty else { return NSSound.beep() }

    let panes = others.flatMap(\.panes)

    guard endingProgram || !asks(.otherWorkspaces(workspace), about: panes, at: shown.focused) else { return }

    closing = nil

    for other in others {
      for pane in other.panes { remember(pane, of: other) }

      drop(other.panes)
    }

    workspaces.removeAll { $0.id != workspace }
    shownID = workspace
    focus(shown.focused)
  }

  func renameTab(_ workspace: String, to name: String) {
    guard let at = workspaces.firstIndex(where: { $0.id == workspace }) else { return }

    let name = PaneWorkspace.ownName(name)

    workspaces[at].name = name == automaticName(of: PaneOutline.Tab(workspaces[at])) ? "" : name
  }

  func moveTab(_ workspace: String, by: Int) {
    guard let at = workspaces.firstIndex(where: { $0.id == workspace }), workspaces.indices.contains(at + by) else {
      return
    }

    workspaces.swapAt(at, at + by)
  }

  func tabNumber(_ workspace: String) -> Int? { outline.tabs.firstIndex { $0.id == workspace }.map { $0 + 1 } }

  func tabName(_ workspace: PaneWorkspace) -> String { tabName(PaneOutline.Tab(workspace)) }

  func tabLabel(_ workspace: PaneWorkspace) -> String { tabLabel(PaneOutline.Tab(workspace)) }

  func tabLabel(_ tab: PaneOutline.Tab) -> String {
    let more = tab.panes.count > 1 ? "+\(tab.panes.count - 1)" : nil

    return [tabNumber(tab.id).map(String.init), tabName(tab), more].compactMap(\.self).joined(separator: " ")
  }

  private func tabName(_ tab: PaneOutline.Tab) -> String { tab.name.isEmpty ? automaticName(of: tab) : tab.name }

  private func automaticName(of tab: PaneOutline.Tab) -> String {
    (tab.maximized ?? tab.panes.first).flatMap { models[$0] ?? leaving[$0]?.model }.map(automaticName) ?? "New tab"
  }

  func automaticName(of model: PaneModel) -> String {
    if let held = model.held { return held.tab }

    let face = app.face(of: model)

    switch model.showing {
    case .rex(let rex): return "Rex · \(rex.sessionName)"
    case .page:
      let place = app.place(in: model)
      let title = model.steadyTitle ?? face.title

      guard app.pages(in: model).isEmpty else { return title }

      return title == place.title ? place.title : "\(place.title) · \(title)"
    default: return face.title
    }
  }

  func arrange(_ order: [String]) {
    let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })

    workspaces.sort { (rank[$0.id] ?? order.count) < (rank[$1.id] ?? order.count) }
  }

  // MARK: Stored layouts

  var layout: PaneLayout? {
    let contents = models.compactMap { pane, model in model.content.map { (pane.raw, $0) } }

    return PaneLayout(
      workspaces: workspaces, shown: shownID, floating: floating, contents: Dictionary(uniqueKeysWithValues: contents)
    )
    .without(Set(models.filter { $0.value.content == nil }.keys))
  }

  func adopt(_ layout: PaneLayout, opening asked: PaneModel?) -> Bool {
    guard let asked, let page = asked.content else { return adopt(layout) }

    return adopt(layout.opening(page, in: asked.id), models: [asked.id: asked])
  }

  func adopt(_ layout: PaneLayout, models given: [PaneID: PaneModel] = [:]) -> Bool {
    guard layout.sound else { return false }

    let alone = !chrome
    var next: [PaneID: PaneModel] = [:]

    for pane in layout.workspaces.flatMap(\.panes) + layout.floating.map(\.pane) {
      next[pane] = given[pane] ?? restored(pane, layout.contents[pane.raw] ?? .empty)
    }

    for model in models.values where next[model.id] !== model { model.detach() }

    forgetClosed()
    closing = nil
    models = next
    workspaces = layout.workspaces
    shownID = layout.shown
    floating = layout.floating
    keyed = nil

    if alone && chrome {
      if let model = models[shown.focused] { activate(model) }

      Task { self.focus(self.shown.focused) }
    } else {
      focus(shown.focused)
    }

    for pane in shown.panes where pane != shown.focused { models[pane]?.waiting = true }

    return true
  }

  func openNextWaiting() {
    let next =
      shown.panes.lazy.compactMap { self.models[$0] }.first(where: \.waiting) ?? models.values.first(where: \.waiting)

    next?.waiting = false
  }

  func reset(to navigation: Navigation) {
    let first = PaneModel(navigation: navigation, showing: .page)
    let workspace = PaneWorkspace(pane: first.id)

    _ = adopt(PaneLayout(workspaces: [workspace], shown: workspace.id, contents: [:]), models: [first.id: first])
  }

  func leave() {
    for model in models.values { model.end() }

    restoredOrigin = nil
    reset(to: Navigation(tab: app.tab, paths: app.paths))
  }

  func switchVisor(showing page: Navigation) {
    SavedPanes.save(self)
    restoredOrigin = nil
    reset(to: page)
  }

  private static func copied(_ node: PaneNode, _ copies: [PaneID: PaneID]) -> PaneNode {
    switch node {
    case .leaf(let pane): .leaf(copies[pane] ?? pane)
    case .split(let axis, let children, let shares):
      .split(axis: axis, children: children.map { copied($0, copies) }, shares: shares)
    }
  }

  private func restored(_ pane: PaneID, _ content: PaneContent) -> PaneModel {
    let model = PaneModel(id: pane, content: content)

    guard model.isPage, let reason = missing(model) else { return model }

    let empty = PaneModel(id: pane, showing: .empty)

    empty.gone = reason

    return empty
  }

  private func missing(_ model: PaneModel) -> String? {
    let place = model.navigation.tab
    let rail = RailShape(app.dashboard)

    if place != .home, !place.reachable(off: rail.off, gh: true, jira: rail.jira == true) {
      return "\(place.title) is turned off."
    }

    if case .conversation(let key) = model.navigation.paths[place]?.last, app.conversation(key) == nil {
      return "That chat was deleted."
    }

    return nil
  }
}

extension PaneContent {
  fileprivate var fresh: PaneContent {
    switch self {
    case .terminal(_, let folder, let fontSize):
      return .terminal(shell: "", folder: folder, fontSize: fontSize)
    case .browser(_, _, let urls, let active):
      return .browser(conversation: nil, urls: urls, active: active)
    case .device(_, let deviceId):
      return .device(conversation: nil, deviceId: deviceId)
    default:
      return self
    }
  }
}
