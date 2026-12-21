import AppKit
import VisorKit

extension PaneStore {
  func newWorkspace(showing: Bool = true) -> PaneID? {
    guard workspaces.count < PaneLimits.shared.workspaces else { return nil }

    let model = PaneModel(showing: .empty)
    let taken = Set(workspaces.map(\.name))
    let name = (1...workspaces.count + 1).map(String.init).first { !taken.contains($0) } ?? ""
    let workspace = PaneWorkspace(name: name, pane: model.id)

    models[model.id] = model
    workspaces.append(workspace)

    if showing { show(workspace.id) }

    return model.id
  }

  func duplicate(_ workspace: String) {
    guard workspaces.count < PaneLimits.shared.workspaces,
      let at = workspaces.firstIndex(where: { $0.id == workspace })
    else { return NSSound.beep() }

    let source = workspaces[at]
    var copies: [PaneID: PaneID] = [:]

    for pane in source.panes {
      let copy = PaneModel(id: PaneID(), content: models[pane]?.content.fresh ?? .empty)

      copies[pane] = copy.id
      models[copy.id] = copy
    }

    let name = String("\(source.name) copy".prefix(PaneLimits.shared.workspaceName))
    let root = Self.copied(source.root, copies)

    guard let made = PaneWorkspace(name: name, root: root, focused: copies[source.focused]) else {
      return drop(Array(copies.values))
    }

    workspaces.insert(made, at: at + 1)
    show(made.id)
  }

  func show(_ workspace: String) {
    guard workspaces.contains(where: { $0.id == workspace }) else { return }

    canvas?.rememberKeys()
    shownID = workspace
    focus(shown.focused)
  }

  func stepWorkspace(_ by: Int) {
    guard workspaces.count > 1, let at = workspaces.firstIndex(where: { $0.id == shownID }) else { return }

    show(workspaces[(at + by + workspaces.count) % workspaces.count].id)
  }

  func closeWorkspace(_ workspace: String, endingProgram: Bool = false) {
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

  func closeOtherWorkspaces(_ workspace: String) {
    for other in workspaces.map(\.id) where other != workspace { closeWorkspace(other) }
  }

  func rename(_ workspace: String, to name: String) {
    let name = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(PaneLimits.shared.workspaceName))

    guard !name.isEmpty, let at = workspaces.firstIndex(where: { $0.id == workspace }) else { return }

    workspaces[at].name = name
  }

  func arrange(_ order: [String]) {
    let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })

    workspaces.sort { (rank[$0.id] ?? order.count) < (rank[$1.id] ?? order.count) }
  }

  // MARK: Stored layouts

  var layout: PaneLayout {
    PaneLayout(
      workspaces: workspaces, shown: shownID, floating: floating,
      contents: Dictionary(uniqueKeysWithValues: models.map { ($0.key.raw, $0.value.content) }))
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

    if alone { Task { self.focus(self.shown.focused) } } else { focus(shown.focused) }

    return true
  }

  func reset() {
    let navigation = Navigation()

    navigation.tab = app.tab
    navigation.paths = app.paths

    let first = PaneModel(navigation: navigation, showing: .page)
    let workspace = PaneWorkspace(name: "1", pane: first.id)

    _ = adopt(PaneLayout(workspaces: [workspace], shown: workspace.id, contents: [:]), models: [first.id: first])
  }

  func leave() {
    for model in models.values { model.end() }

    reset()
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

    if !app.tabs.contains(place), place != .home { return "\(place.title) is turned off." }

    if case .conversation(let key) = model.navigation.paths[place]?.last, app.conversation(key) == nil {
      return "That chat was deleted."
    }

    return nil
  }
}

extension PaneContent {
  fileprivate var fresh: PaneContent {
    if case .terminal(_, let folder, let fontSize) = self {
      return .terminal(shell: "", folder: folder, fontSize: fontSize)
    }

    return self
  }
}
