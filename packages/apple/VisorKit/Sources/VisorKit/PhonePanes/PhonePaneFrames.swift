import CoreGraphics

public struct PhoneGap: Equatable, Identifiable, Sendable {
  public enum Release: Equatable, Sendable {
    case stop(Double)
    case fill(PaneID)
    case back
  }

  private static let edge = 0.22
  private static let thirds = [1.0 / 3, 0.5, 2.0 / 3]

  public let divider: PaneDivider
  public let before, after: PaneID?
  public let held: Bool

  public var id: [Int] { divider.path + [divider.index] }

  private var room: Double { divider.end - divider.start - PhonePaneLayout.gap }

  public var stops: [Double] {
    held ? [] : Self.thirds.filter { room * $0 >= divider.leastLeading && room * (1 - $0) >= divider.leastTrailing }
  }

  public func share(at position: Double) -> Double {
    guard room > 0 else { return 0.5 }

    return min(max((position - PhonePaneLayout.gap / 2 - divider.start) / room, 0), 1)
  }

  public func release(at share: Double) -> Release {
    if share < Self.edge, let after { return .fill(after) }

    if share > 1 - Self.edge, let before { return .fill(before) }

    return stops.min { abs($0 - share) < abs($1 - share) }.map(Release.stop) ?? .back
  }
}

public struct PhonePaneFrame: Equatable, Sendable {
  public struct Clear: Equatable, Sendable {
    public var top = 0.0
    public var leading = 0.0
    public var bottom = 0.0
    public var trailing = 0.0
  }

  public var frame: CGRect
  public var clear = Clear()
  public var visible: Bool
}

public struct PhonePaneFrames: Equatable, Sendable {
  public var panes: [PaneID: PhonePaneFrame]
  public var gaps: [PhoneGap]

  // oxlint-disable-next-line visor/comments -- iOS fits a bar beside an upright Duo's clock, and draws a page that starts in the safe area from its edge
  /// Starts the pane in the clock's corner past the safe area, so its bar has room for a title.
  func belowClock(in window: PhoneWindow) -> PhonePaneFrames {
    guard window.top > 0 else { return self }

    var next = self

    next.panes = panes.mapValues { place in
      guard place.visible, place.frame.minX > 0, place.frame.minY == 0 else { return place }

      var place = place

      place.clear.top = window.top + 1

      return place
    }

    return next
  }
}

extension PhonePaneLayout {
  public func frames(in window: PhoneWindow) -> PhonePaneFrames {
    let whole = CGRect(origin: .zero, size: window.size)
    let placed = placed(most: window.most)

    guard placed.count > 1 else {
      return PhonePaneFrames(
        panes: panes.reduce(into: [:]) { $0[$1] = PhonePaneFrame(frame: whole, visible: placed.contains($1)) }, gaps: []
      )
    }

    let root = root(placing: placed, in: window)
    let solved = PaneFrames.solve(root, in: window.area, gap: Self.gap, least: PaneLimits.shared.least)
    let gaps = solved.dividers.map { Self.gap(on: $0, of: root, held: window.fold != nil && $0.path.isEmpty) }
    let fallback = solved.panes[placed[placed.count - 1]] ?? whole
    var frames = panes.reduce(into: [PaneID: PhonePaneFrame]()) { frames, pane in
      frames[pane] = PhonePaneFrame(frame: solved.panes[pane] ?? fallback, visible: solved.panes[pane] != nil)
    }

    if let filled {
      frames = frames.mapValues { PhonePaneFrame(frame: $0.frame, visible: false) }
      frames[filled] = PhonePaneFrame(frame: whole, visible: true)

      return PhonePaneFrames(panes: frames, gaps: [])
    }

    if let fold = window.fold, fold.bent, let gap = gaps.first(where: \.held) {
      let margin = max(fold.clearance - Self.gap / 2, 0)

      frames = frames.mapValues { Self.clearing(gap.divider, by: margin, $0) }
    }

    return PhonePaneFrames(panes: frames, gaps: gaps).belowClock(in: window)
  }

  private func root(placing placed: [PaneID], in window: PhoneWindow) -> PaneNode {
    var root = workspace.root

    if placed.count < panes.count {
      let share = workspace.firstShare

      root = .split(axis: .column, children: placed.map(PaneNode.leaf), shares: [share, 1 - share])
    }

    if window.isWide { root = root.turned() }

    guard let fold = window.fold else { return root }

    let area = window.area
    let start = window.isWide ? area.minX : area.minY
    let room = (window.isWide ? area.width : area.height) - Self.gap
    let share = (fold.middle - Self.gap / 2 - start) / room

    return root.changing(at: []) { _, _, shares in share > 0 && share < 1 ? [share, 1 - share] : shares }
  }

  private static func gap(on divider: PaneDivider, of root: PaneNode, held: Bool) -> PhoneGap {
    let split = divider.path.reduce(root) { node, step in
      if case .split(_, let children, _) = node { children[step] } else { node }
    }

    guard case .split(_, let children, _) = split else {
      return PhoneGap(divider: divider, before: nil, after: nil, held: held)
    }

    return PhoneGap(
      divider: divider, before: pane(children[divider.index]), after: pane(children[divider.index + 1]), held: held)
  }

  private static func clearing(_ fold: PaneDivider, by margin: Double, _ pane: PhonePaneFrame) -> PhonePaneFrame {
    var pane = pane

    if fold.axis == .row {
      if pane.frame.maxX == fold.frame.minX { pane.clear.trailing = margin }

      if pane.frame.minX == fold.frame.maxX { pane.clear.leading = margin }
    } else {
      if pane.frame.maxY == fold.frame.minY { pane.clear.bottom = margin }

      if pane.frame.minY == fold.frame.maxY { pane.clear.top = margin }
    }

    return pane
  }
}
