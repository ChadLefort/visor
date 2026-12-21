import AppKit
import VisorKit

extension PaneStore {
  private static let step = 0.05

  func canMove(_ side: PaneSide) -> Bool { moved(shown.focused, side) != nil }

  func move(_ side: PaneSide) {
    guard let next = moved(shown.focused, side) else { return NSSound.beep() }

    set(next)
    focus(shown.focused)
  }

  func canMove(_ pane: PaneID, to target: PaneDropTarget) -> Bool { moved(pane, to: target) != nil }

  func move(_ pane: PaneID, to target: PaneDropTarget) -> Bool {
    guard let next = moved(pane, to: target) else { return false }

    set(next)
    focus(pane)

    return true
  }

  private func moved(_ pane: PaneID, to target: PaneDropTarget) -> PaneWorkspace? {
    switch target {
    case .beside(let beside, let side): shown.moving(pane, beside: beside, side, in: bounds)
    case .along(let side): shown.moving(pane, along: side, in: bounds)
    case .onto(let other): shown.swapping(pane, with: other)
    }
  }

  func move(_ pane: PaneID, toWorkspace workspace: String) {
    guard workspace != shownID, shown.panes.count > 1,
      let at = workspaces.firstIndex(where: { $0.id == workspace }),
      let next = workspaces[at].splitting(workspaces[at].focused, .right, new: pane, in: bounds)
    else { return NSSound.beep() }

    update { _ = $0.close(pane) }
    workspaces[at] = next
    focus(shown.focused)
  }

  func canGrow(_ side: PaneSide) -> Bool { edge(of: shown.focused, side) != nil }

  func grow(_ side: PaneSide) {
    guard let divider = edge(of: shown.focused, side) else { return NSSound.beep() }

    let gap = PaneFrames.gap
    let by = Self.step * (side == .left || side == .up ? -1 : 1)
    let share = divider.share(
      at: divider.position(of: divider.share(at: divider.middle, gap: gap) + by, gap: gap), gap: gap)

    resize(divider, to: share)
  }

  private func moved(_ pane: PaneID, _ side: PaneSide) -> PaneWorkspace? {
    if let beside = shown.frames(in: bounds).neighbor(of: pane, side, recent: shown.focusOrder) {
      return shown.swapping(pane, with: beside)
    }

    return shown.moving(pane, along: side, in: bounds)
  }

  private func edge(of pane: PaneID, _ side: PaneSide) -> PaneDivider? {
    let frames = shown.frames(in: bounds)

    guard shown.maximized == nil, let frame = frames.panes[pane] else { return nil }

    let along = frames.dividers.filter { divider in
      guard divider.axis == side.axis else { return false }

      return side.axis == .row
        ? divider.frame.minY < frame.maxY && divider.frame.maxY > frame.minY
        : divider.frame.minX < frame.maxX && divider.frame.maxX > frame.minX
    }
    let near = Self.touching(along, frame, side)

    return near ?? Self.touching(along, frame, Self.opposite(side))
  }

  private static func opposite(_ side: PaneSide) -> PaneSide {
    switch side {
    case .left: .right
    case .right: .left
    case .up: .down
    case .down: .up
    }
  }

  private static func touching(_ dividers: [PaneDivider], _ frame: CGRect, _ side: PaneSide) -> PaneDivider? {
    dividers.first { divider in
      switch side {
      case .left: abs(divider.frame.maxX - frame.minX) < 1
      case .right: abs(divider.frame.minX - frame.maxX) < 1
      case .up: abs(divider.frame.maxY - frame.minY) < 1
      case .down: abs(divider.frame.minY - frame.maxY) < 1
      }
    }
  }
}
