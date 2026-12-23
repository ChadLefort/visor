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

    for workspace in next { set(workspace) }

    focus(pane)

    if case .onto(let other) = target, !workspaces.contains(where: { $0.panes.contains(other) }) { forget([other]) }

    return true
  }

  private func moved(_ pane: PaneID, to target: PaneDropTarget) -> [PaneWorkspace]? {
    guard shown.panes.contains(pane) else { return brought(pane, to: target) }

    let next =
      switch target {
      case .beside(let beside, let side): shown.moving(pane, beside: beside, side, in: bounds)
      case .along(let side): shown.moving(pane, along: side, in: bounds)
      case .onto(let other): shown.swapping(pane, with: other)
      }

    return next.map { [$0] }
  }

  /// A pane dragged here from another tab. Its own tab keeps at least one pane.
  private func brought(_ pane: PaneID, to target: PaneDropTarget) -> [PaneWorkspace]? {
    guard var home = workspaces.first(where: { $0.panes.contains(pane) }) else { return nil }

    if case .onto(let other) = target {
      guard shown.panes.contains(other) else { return nil }

      var next = shown

      next.replace(other, with: pane)

      if case .empty? = models[other]?.showing {
        guard home.close(pane) else { return nil }
      } else {
        home.replace(pane, with: other)
      }

      return [home, next]
    }

    guard let next = adding(pane, at: target), home.close(pane) else { return nil }

    return [home, next]
  }

  func adding(_ pane: PaneID, at target: PaneDropTarget) -> PaneWorkspace? {
    switch target {
    case .beside(let beside, let side): shown.splitting(beside, side, new: pane, in: bounds)
    case .along(let side): shown.splittingRoot(side, new: pane, in: bounds)
    case .onto: nil
    }
  }

  @discardableResult
  func move(_ pane: PaneID, toWorkspace workspace: String) -> Bool {
    guard var home = workspaces.first(where: { $0.panes.contains(pane) }), home.id != workspace, home.panes.count > 1,
      let at = workspaces.firstIndex(where: { $0.id == workspace })
    else {
      NSSound.beep()

      return false
    }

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
      NSSound.beep()

      return false
    }

    _ = home.close(pane)
    set(home)
    workspaces[at] = target

    if let dropped { forget([dropped]) }

    focus(shown.focused)
    Haptics.levelChange()

    return true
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

    return near ?? Self.touching(along, frame, side.opposite)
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
