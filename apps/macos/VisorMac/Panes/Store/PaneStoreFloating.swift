import AppKit
import VisorKit

extension PaneStore {
  func floats(_ pane: PaneID) -> Bool { floating.contains { $0.pane == pane } }

  func leads(_ pane: PaneID) -> Bool { shown.focused == pane || floats(pane) }

  func float(_ pane: PaneID, to frame: CGRect) -> Bool {
    guard shown.panes.contains(pane), floating.count < PaneLimits.shared.floating else { return false }

    if shown.panes.count == 1 {
      let stays = PaneModel(showing: .empty)

      models[stays.id] = stays
      update { $0.replace(pane, with: stays.id) }
    } else {
      update { _ = $0.close(pane) }
    }

    floating.append(FloatingPane(pane: pane, frame: frame))
    focus(shown.focused)

    return true
  }

  func canDock(_ pane: PaneID, to target: PaneDropTarget) -> Bool {
    switch target {
    case .beside(let beside, let side): shown.splitting(beside, side, new: pane, in: bounds) != nil
    case .along(let side): shown.splittingRoot(side, new: pane, in: bounds) != nil
    case .onto(let onto): shown.panes.contains(onto)
    }
  }

  func dock(_ pane: PaneID, _ target: PaneDropTarget? = nil, focusing: Bool = true) -> Bool {
    guard let at = floating.firstIndex(where: { $0.pane == pane }) else { return false }

    let before = shown.focused
    var swapped: PaneID?

    switch target {
    case .beside(let beside, let side)?:
      guard let next = shown.splitting(beside, side, new: pane, in: bounds) else { return false }

      set(next)
    case .along(let side)?:
      guard let next = shown.splittingRoot(side, new: pane, in: bounds) else { return false }

      set(next)
    case .onto(let onto)?:
      guard shown.panes.contains(onto) else { return false }

      update { $0.replace(onto, with: pane) }

      if case .empty? = models[onto]?.showing {
        forget([onto])
      } else {
        swapped = onto
      }
    case nil:
      if let waiting = models[before], case .empty = waiting.showing {
        update { $0.replace(before, with: pane) }
        forget([before])
      } else if let next = dockRoom(for: pane, beside: before) {
        set(next)
      } else {
        return false
      }
    }

    if let swapped {
      floating[at] = FloatingPane(pane: swapped, frame: floating[at].frame)
    } else {
      floating.remove(at: at)
    }

    if keyed == pane { keyed = nil }

    if focusing || !shown.panes.contains(before) { focus(pane) } else { focus(before, keys: false) }

    return true
  }

  private func dockRoom(for pane: PaneID, beside before: PaneID) -> PaneWorkspace? {
    let workspace = shown
    let room = bounds
    let frames = workspace.frames(in: room).panes
    let area = { (id: PaneID) in (frames[id]?.width ?? 0) * (frames[id]?.height ?? 0) }
    let others = workspace.panes.filter { $0 != before }.sorted { area($0) > area($1) }
    let spots = ([before] + others).flatMap { [($0, PaneSide.right), ($0, .down)] }

    return spots.lazy.compactMap { workspace.splitting($0.0, $0.1, new: pane, in: room) }.first
      ?? [PaneSide.right, .down].lazy.compactMap { workspace.splittingRoot($0, new: pane, in: room) }.first
  }

  func closeFloating(_ pane: PaneID) {
    guard floats(pane) else { return }

    floating.removeAll { $0.pane == pane }
    forget([pane])

    if keyed == pane { follow(nil) }
  }

  func follow(_ floating: PaneID?) {
    keyed = floating.flatMap { floats($0) ? $0 : nil }

    if let model = models[keyed ?? shown.focused] { activate(model) }
  }

  func keep(_ frame: CGRect, of pane: PaneID) {
    guard let at = floating.firstIndex(where: { $0.pane == pane }), floating[at].frame != frame else { return }

    floating[at].frame = frame
  }
}
