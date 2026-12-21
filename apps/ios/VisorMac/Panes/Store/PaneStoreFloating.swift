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

  func canDock(_ pane: PaneID, _ side: PaneSide = .right) -> Bool {
    if case .empty? = models[shown.focused]?.showing { return true }

    return shown.splitting(shown.focused, side, new: pane, in: bounds) != nil
  }

  func dock(_ pane: PaneID, _ target: PaneDropTarget? = nil, focusing: Bool = true) -> Bool {
    guard let at = floating.firstIndex(where: { $0.pane == pane }) else { return false }

    let before = shown.focused

    switch target {
    case .beside(let beside, let side)?:
      guard let next = shown.splitting(beside, side, new: pane, in: bounds) else { return false }

      set(next)
    case .along(let side)?:
      guard let next = shown.splittingRoot(side, new: pane, in: bounds) else { return false }

      set(next)
    case .onto(let onto)?:
      update { $0.replace(onto, with: pane) }
      forget([onto])
    case nil:
      if let waiting = models[before], case .empty = waiting.showing {
        update { $0.replace(before, with: pane) }
        forget([before])
      } else if let next = shown.splitting(before, .right, new: pane, in: bounds) {
        set(next)
      } else {
        return false
      }
    }

    floating.remove(at: at)

    if keyed == pane { keyed = nil }

    if focusing || !shown.panes.contains(before) { focus(pane) } else { focus(before, keys: false) }

    return true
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
