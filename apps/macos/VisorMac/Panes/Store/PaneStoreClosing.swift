import AppKit
import VisorKit

struct PaneClosing: Equatable {
  enum What: Equatable {
    case pane(PaneID)
    case others(PaneID)
    case workspace(String)
    case otherWorkspaces(String)
  }

  let what: What
  let programs: [String]
  let anchor: PaneID
}

struct PaneClosed {
  let model: PaneModel
  let beside: PaneID?
  let side: PaneSide
  let before: PaneWorkspace
}

struct PaneLeaving {
  let model: PaneModel
  let led: Bool
}

extension PaneStore {
  private static let remembered = 10

  func asks(_ what: PaneClosing.What, about panes: [PaneID], at anchor: PaneID) -> Bool {
    let programs = panes.compactMap { models[$0]?.runningProgram }

    guard !programs.isEmpty else { return false }

    closing = PaneClosing(what: what, programs: programs, anchor: anchor)

    return true
  }

  func confirmClosing() {
    guard let closing else { return }

    switch closing.what {
    case .pane(let pane): close(pane, endingProgram: true)
    case .others(let pane): closeOthers(pane, endingProgram: true)
    case .workspace(let workspace): closeTab(workspace, endingProgram: true)
    case .otherWorkspaces(let workspace): closeOtherTabs(workspace, endingProgram: true)
    }
  }

  // oxlint-disable-next-line visor/comments -- the server keeps a detached pane shell and replays it when reattached
  /// A closed pane waits here for Reopen Closed Pane. An idle terminal is only detached, since the server keeps its
  /// shell and replays it; one running a program was asked about, and ends. A browser's developer tools end too.
  func remember(_ pane: PaneID, of workspace: PaneWorkspace) {
    guard let model = models[pane] else { return }

    if case .empty = model.showing { return }

    guard model.runningProgram == nil, model.tools == nil else { return }

    let frames = workspace.frames(in: bounds)
    let sides: [(PaneSide, PaneSide)] = [(.left, .right), (.up, .down), (.right, .left), (.down, .up)]
    let found = sides.lazy.compactMap { toward, back in
      frames.neighbor(of: pane, toward, recent: workspace.focusOrder).map { ($0, back) }
    }
    .first

    closed.insert(PaneClosed(model: model, beside: found?.0, side: found?.1 ?? .right, before: workspace), at: 0)

    for old in closed.dropFirst(Self.remembered) { old.model.end() }

    closed = Array(closed.prefix(Self.remembered))
  }

  // oxlint-disable-next-line visor/comments -- a terminal the server detached has no screen left to draw
  /// Takes panes out of the tabs. One the window still shows keeps its session and its look until its picture has
  /// gone; then it is detached if Reopen Closed Pane can bring it back, and ended if not.
  func drop(_ panes: [PaneID]) {
    for pane in panes {
      guard let model = models.removeValue(forKey: pane) else { continue }

      if let canvas, canvas.shows(pane) {
        leaving[pane] = PaneLeaving(model: model, led: canvas.workspace?.focused == pane)
      } else {
        letGo(model)
      }
    }
  }

  func left(_ pane: PaneID) {
    if let gone = leaving.removeValue(forKey: pane) { letGo(gone.model) }
  }

  func leaveAll() {
    for pane in Array(leaving.keys) { left(pane) }
  }

  private func letGo(_ model: PaneModel) {
    if closed.contains(where: { $0.model === model }) { model.detach() } else { model.end() }
  }

  var canReopen: Bool { !closed.isEmpty }

  func reopen() {
    guard let last = closed.first, models[last.model.id] == nil else { return NSSound.beep() }

    guard let next = room(for: last) else { return NSSound.beep() }

    closed.removeFirst()
    leaving[last.model.id] = nil
    models[last.model.id] = last.model
    set(next)
    focus(last.model.id)
  }

  private func room(for last: PaneClosed) -> PaneWorkspace? {
    var without = last.before

    if without.close(last.model.id), without.id == shownID, without.root == shown.root { return last.before }

    return shown.fitting(last.model.id, first: last.beside.map { [($0, last.side)] } ?? [], in: bounds)
  }

  func cancelSplit(_ pane: PaneID) {
    guard let origin = models[pane]?.origin, let before = origin.before, before.id == shownID,
      before.splitting(origin.pane, origin.side, new: pane, in: bounds)?.root == shown.root
    else { return close(pane) }

    closing = nil
    set(before)
    drop([pane])
    focus(shown.focused)
  }

  func forgetClosed() {
    for old in closed { old.model.end() }

    closed = []
  }
}
