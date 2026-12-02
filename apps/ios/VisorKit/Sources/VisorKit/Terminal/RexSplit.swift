import CoreGraphics

public indirect enum RexSplit: Equatable, Sendable {
  public enum Axis: Sendable { case across, down }

  case pane(String)
  case split(Axis, ratio: Double, first: RexSplit, second: RexSplit)

  // oxlint-disable-next-line visor/comments
  // Rex sends each pane's rectangle, not its split tree, so the tree is rebuilt from cuts that run
  // across the whole area. Several cuts in one direction pair up around the one nearest the middle.
  public init?(tiling tiles: [(id: String, frame: CGRect)], in bounds: CGRect = RexSplit.whole) {
    if tiles.count == 1, let only = tiles.first {
      self = .pane(only.id)

      return
    }

    guard let cut = Self.cut(tiles, in: bounds) else { return nil }

    let before = tiles.filter { cut.axis == .across ? $0.frame.midX < cut.at : $0.frame.midY < cut.at }
    let after = tiles.filter { cut.axis == .across ? $0.frame.midX >= cut.at : $0.frame.midY >= cut.at }
    let (head, tail) = bounds.divided(
      atDistance: cut.axis == .across ? cut.at - bounds.minX : cut.at - bounds.minY,
      from: cut.axis == .across ? .minXEdge : .minYEdge)

    guard let first = RexSplit(tiling: before, in: head), let second = RexSplit(tiling: after, in: tail) else {
      return nil
    }

    let extent = cut.axis == .across ? bounds.width : bounds.height
    let start = cut.axis == .across ? bounds.minX : bounds.minY

    self = .split(cut.axis, ratio: extent > 0 ? (cut.at - start) / extent : 0.5, first: first, second: second)
  }

  public static let whole = CGRect(x: 0, y: 0, width: 1, height: 1)

  public func removing(_ id: String) -> RexSplit? {
    switch self {
    case .pane(let pane):
      return pane == id ? nil : self
    case .split(let axis, let ratio, let first, let second):
      guard let kept = first.removing(id) else { return second.removing(id) }
      guard let other = second.removing(id) else { return kept }

      return .split(axis, ratio: ratio, first: kept, second: other)
    }
  }

  public func inserting(_ id: String, onto target: String, side: RexDropSide) -> RexSplit {
    switch self {
    case .pane(target):
      let moved = RexSplit.pane(id)

      return switch side {
      case .left: .split(.across, ratio: 0.5, first: moved, second: self)
      case .right: .split(.across, ratio: 0.5, first: self, second: moved)
      case .top: .split(.down, ratio: 0.5, first: moved, second: self)
      case .bottom: .split(.down, ratio: 0.5, first: self, second: moved)
      }
    case .pane:
      return self
    case .split(let axis, let ratio, let first, let second):
      return .split(
        axis, ratio: ratio, first: first.inserting(id, onto: target, side: side),
        second: second.inserting(id, onto: target, side: side))
    }
  }

  public func frames(in bounds: CGRect = RexSplit.whole) -> [(id: String, frame: CGRect)] {
    switch self {
    case .pane(let id):
      return [(id, bounds)]
    case .split(let axis, let ratio, let first, let second):
      let (head, tail) = bounds.divided(
        atDistance: (axis == .across ? bounds.width : bounds.height) * ratio,
        from: axis == .across ? .minXEdge : .minYEdge)

      return first.frames(in: head) + second.frames(in: tail)
    }
  }

  private static func cut(_ tiles: [(id: String, frame: CGRect)], in bounds: CGRect) -> (axis: Axis, at: CGFloat)? {
    let tolerance = 0.02
    let cuts = [Axis.across, .down].flatMap { axis in
      tiles.map { axis == .across ? $0.frame.maxX : $0.frame.maxY }
        .filter { at in
          let (low, high) = axis == .across ? (bounds.minX, bounds.maxX) : (bounds.minY, bounds.maxY)

          return at > low + tolerance && at < high - tolerance
            && tiles.allSatisfy { tile in
              let (start, end) =
                axis == .across ? (tile.frame.minX, tile.frame.maxX) : (tile.frame.minY, tile.frame.maxY)

              return end <= at + tolerance || start >= at - tolerance
            }
        }
        .map { (axis: axis, at: $0) }
    }

    return cuts.min { offCentre($0, bounds) < offCentre($1, bounds) }
  }

  private static func offCentre(_ cut: (axis: Axis, at: CGFloat), _ bounds: CGRect) -> Double {
    cut.axis == .across ? abs(cut.at - bounds.midX) / bounds.width : abs(cut.at - bounds.midY) / bounds.height
  }
}

public enum RexPaneMove: Equatable, Sendable {
  case split(onto: String, side: RexDropSide)
  case breakOut
  case putBack
}

public struct RexTile: Equatable, Sendable, Identifiable {
  public let id: String
  public let frame: CGRect
  public let floating: Bool

  public init(id: String, frame: CGRect, floating: Bool) {
    self.id = id
    self.frame = frame
    self.floating = floating
  }
}

extension RexSessions.Window {
  public var tiles: [RexTile] {
    stacked.map { RexTile(id: $0.id, frame: $0.frame(in: RexSplit.whole.size), floating: $0.floating) }
  }
}

extension RexSessions.Session {
  public func window(holding block: String) -> RexSessions.Window? {
    windows.first { window in window.panes.contains { $0.id == block } }
  }

  public func move(of block: String, over target: RexSessions.Pane?, side: RexDropSide) -> RexPaneMove? {
    guard let target else { return breaksOut(block) ? .breakOut : nil }

    if target.id == block { return .putBack }

    return target.floating ? nil : .split(onto: target.id, side: side)
  }

  public func breaksOut(_ block: String) -> Bool {
    guard let window = window(holding: block) else { return false }

    let tiled = window.panes.filter { !$0.floating }

    return tiled.count > 1 && tiled.contains { $0.id == block }
  }

  public func layout(after move: RexPaneMove, of block: String) -> [RexTile]? {
    switch move {
    case .putBack:
      return nil
    case .breakOut:
      return [RexTile(id: block, frame: RexSplit.whole, floating: false)]
    case .split(let target, let side):
      guard let window = window(holding: target) else { return nil }

      let tiled = window.panes.filter { !$0.floating }
      let tree = RexSplit(tiling: tiled.map { ($0.id, $0.frame(in: RexSplit.whole.size)) })

      guard let rest = tree?.removing(block) else { return nil }

      return rest.inserting(block, onto: target, side: side).frames().map {
        RexTile(id: $0.id, frame: $0.frame, floating: false)
      }
        + window.panes.filter { $0.floating && $0.id != block }.map {
          RexTile(id: $0.id, frame: $0.frame(in: RexSplit.whole.size), floating: true)
        }
    }
  }
}
