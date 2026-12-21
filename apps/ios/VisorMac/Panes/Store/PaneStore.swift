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
  var workspaces: [PaneWorkspace]
  var shownID: String
  var models: [PaneID: PaneModel]
  private(set) var active: PaneModel
  var floating: [FloatingPane] = []
  var keyed: PaneID?
  var divider: PaneDividerMark?
  var closing: PaneClosing?
  var closed: [PaneClosed] = []
  #if DEBUG
    var hoverForCapture: PaneID?
  #endif
  @ObservationIgnored var animates = true
  @ObservationIgnored var bounds = CGRect.zero
  var area = CGRect.zero
  @ObservationIgnored weak var canvas: PaneCanvasView?

  init(app: AppModel) {
    let first = PaneModel(navigation: app.navigation, showing: .page)
    let workspace = PaneWorkspace(name: "1", pane: first.id)

    self.app = app
    workspaces = [workspace]
    shownID = workspace.id
    models = [first.id: first]
    active = first
  }

  var shown: PaneWorkspace { workspaces.first { $0.id == shownID } ?? workspaces[0] }

  var docked: PaneModel { models[shown.focused] ?? active }

  // oxlint-disable-next-line visor/comments -- the one-page window's NavigationStack follows AppModel's navigation
  /// One page alone looks as the window always has. A pane out in a window of its own keeps the rest drawn as
  /// panes: the one-page window's stack follows the app's navigation, which a floating pane takes with the keys.
  var chrome: Bool {
    workspaces.count > 1 || shown.panes.count > 1 || !floating.isEmpty || models[shown.focused]?.isPage == false
  }

  var count: String {
    let panes = shown.panes.count

    return panes == 1 ? "1 pane" : "\(panes) panes"
  }

  var countLine: String {
    let panes = shown.panes

    if let maximized = shown.maximized, let at = panes.firstIndex(of: maximized) {
      return "\(at + 1) of \(panes.count), maximized"
    }

    return count
  }

  func focus(_ pane: PaneID, keys: Bool = true) {
    guard shown.panes.contains(pane), let model = models[pane] else { return }

    if shown.focused != pane { canvas?.rememberKeys() }

    update { $0.focus(pane) }

    guard keyed == nil else { return }

    activate(model)

    if keys { canvas?.giveKeys(to: pane) }
  }

  func canSplit(_ side: PaneSide, from pane: PaneID? = nil) -> Bool {
    shown.splitting(pane ?? shown.focused, side, new: PaneID(), in: bounds) != nil
  }

  func split(_ side: PaneSide, from pane: PaneID? = nil) {
    let target = pane ?? shown.focused

    if pane == nil, let model = models[target], let origin = model.origin, shown.panes.contains(origin.pane) {
      return place(model, beside: origin.pane, side)
    }

    guard open(side, beside: target) != nil else { return NSSound.beep() }

    say("Split \(side.axis == .row ? "right" : "down"). New pane, \(place(of: shown.focused)).")
  }

  func open(_ side: PaneSide, beside target: PaneID, focusing: Bool = true) -> PaneID? {
    guard let home = workspaces.first(where: { $0.panes.contains(target) }) else { return nil }

    let new = PaneModel(showing: .empty)

    guard var next = home.splitting(target, side, new: new.id, in: bounds) else { return nil }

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
        closeWorkspace(shownID, endingProgram: true)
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

  func focusNumber(_ number: Int) {
    let panes = shown.panes

    if panes.indices.contains(number - 1) { focus(panes[number - 1]) }
  }

  func focusOther() {
    if let other = shown.focusOrder.dropFirst().first { focus(other) }
  }

  func neighbor(_ side: PaneSide) -> PaneID? {
    shown.frames(in: bounds).neighbor(of: shown.focused, side, recent: shown.focusOrder)
  }

  func toggleMaximized(_ pane: PaneID? = nil, keys: Bool = true) {
    guard shown.panes.count > 1 else { return }

    update { $0.toggleMaximized(pane ?? $0.focused) }
    focus(shown.focused, keys: keys)
    Haptics.levelChange()
    say(shown.maximized == nil ? "Restored." : "Maximized.")
  }

  func resize(_ divider: PaneDivider, to share: Double) { update { $0.resize(divider, to: share) } }

  func evenAll() { update { $0.evenAll() } }

  func fill(_ pane: PaneID, with routes: [Route]) {
    models[pane]?.show(routes, among: app.tabs)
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

  func drop(_ panes: [PaneID]) {
    for pane in panes { models[pane] = nil }
  }

  func forget(_ panes: [PaneID]) {
    for pane in panes {
      models[pane]?.end()
      models[pane] = nil
    }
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
