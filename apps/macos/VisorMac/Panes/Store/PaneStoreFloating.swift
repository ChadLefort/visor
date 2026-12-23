import AppKit
import VisorKit

extension PaneStore {
  func floats(_ pane: PaneID) -> Bool { floating.contains { $0.pane == pane } }

  func leads(_ pane: PaneID) -> Bool { shown.focused == pane || floats(pane) || leaving[pane]?.led == true }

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
    if case .onto(let onto) = target { shown.panes.contains(onto) } else { adding(pane, at: target) != nil }
  }

  func dock(_ pane: PaneID, _ target: PaneDropTarget? = nil, focusing: Bool = true) -> Bool {
    guard let at = floating.firstIndex(where: { $0.pane == pane }) else { return false }

    let before = shown.focused
    var swapped: PaneID?

    switch target {
    case .onto(let onto)?:
      guard shown.panes.contains(onto) else { return false }

      update { $0.replace(onto, with: pane) }

      if case .empty? = models[onto]?.showing {
        drop([onto])
      } else {
        swapped = onto
      }
    case let target?:
      guard let next = adding(pane, at: target) else { return false }

      set(next)
    case nil:
      if let waiting = models[before], case .empty = waiting.showing {
        update { $0.replace(before, with: pane) }
        drop([before])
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
    shown.fitting(pane, first: [(before, .right), (before, .down)], in: bounds)
      ?? [PaneSide.right, .down].lazy.compactMap { self.adding(pane, at: .along($0)) }.first
  }

  func closeFloating(_ pane: PaneID) {
    guard floats(pane) else { return }

    floating.removeAll { $0.pane == pane }
    drop([pane])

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
