import AppKit
import VisorKit

extension PaneStore {
  private static let step = 0.05
  private static let fastStep = 0.15
  private static let chipHold = Duration.milliseconds(800)

  func canMove(_ side: PaneSide) -> Bool { canMove(shown.focused, side) }

  func canMove(_ pane: PaneID, _ side: PaneSide) -> Bool { moved(pane, side) != nil }

  func move(_ side: PaneSide) { move(shown.focused, side) }

  func move(_ pane: PaneID, _ side: PaneSide) {
    guard let next = moved(pane, side) else { return NSSound.beep() }

    set(next)
    focus(pane)
    Haptics.alignment()
  }

  func canMove(_ pane: PaneID, to target: PaneDropTarget) -> Bool {
    floats(pane) ? canDock(pane, to: target) : moved(pane, to: target) != nil
  }

  func move(_ pane: PaneID, to target: PaneDropTarget) -> Bool {
    if floats(pane) { return dock(pane, target, focusing: true) }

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
      let at = workspaces.firstIndex(where: { $0.id == workspace })
    else { return NSSound.beep() }

    var target = workspaces[at]
    var dropped: PaneID?

    if target.panes.count == 1, let waiting = models[target.focused], case .empty = waiting.showing {
      dropped = target.focused
      target.replace(target.focused, with: pane)
    } else if let split = target.splitting(target.focused, .right, new: pane, in: bounds)
      ?? target.splitting(target.focused, .down, new: pane, in: bounds)
    {
      target = split
    } else {
      return NSSound.beep()
    }

    update { _ = $0.close(pane) }
    workspaces[at] = target

    if let dropped { forget([dropped]) }

    focus(shown.focused)
    Haptics.levelChange()
  }

  func canGrow(_ side: PaneSide) -> Bool { edge(of: shown.focused, side) != nil }

  func grow(_ side: PaneSide, fast: Bool = false) {
    guard let divider = edge(of: shown.focused, side) else { return NSSound.beep() }

    let gap = PaneFrames.gap
    let delta = (fast ? Self.fastStep : Self.step) * (side == .left || side == .up ? -1 : 1)
    let share = divider.share(
      at: divider.position(of: divider.share(at: divider.middle, gap: gap) + delta, gap: gap), gap: gap)

    resize(divider, to: share)
    flashDivider(at: divider.path, index: divider.index)
  }

  private func flashDivider(at path: [Int], index: Int) {
    guard let moved = shown.frames(in: bounds).dividers.first(where: { $0.path == path && $0.index == index }) else {
      return
    }

    let leading = Int((moved.share(at: moved.middle, gap: PaneFrames.gap) * 100).rounded())

    PaneDividerOverlay.shared.flash(
      PaneDividerMark(frame: moved.frame, axis: moved.axis, dragging: true, leading: leading), for: Self.chipHold)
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
