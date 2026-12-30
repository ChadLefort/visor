import CoreGraphics

public indirect enum RexSplit: Equatable, Sendable {
  public enum Axis: Sendable { case across, down }

  case pane(String)
  case split(Axis, ratio: Double, first: RexSplit, second: RexSplit)

  public static let whole = CGRect(x: 0, y: 0, width: 1, height: 1)

  public func removing(_ id: String) -> RexSplit? { filtering { $0 != id } }

  func filtering(_ keeps: (String) -> Bool) -> RexSplit? {
    switch self {
    case .pane(let id):
      return keeps(id) ? self : nil
    case .split(let axis, let ratio, let first, let second):
      guard let kept = first.filtering(keeps) else { return second.filtering(keeps) }
      guard let other = second.filtering(keeps) else { return kept }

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

  public func frames(in bounds: CGRect = whole, gap: Double = 0) -> [(id: String, frame: CGRect)] {
    switch self {
    case .pane(let id):
      return [(id, bounds)]
    case .split(let axis, let ratio, let first, let second):
      let edge: CGRectEdge = axis == .across ? .minXEdge : .minYEdge
      let share = max(0, (axis == .across ? bounds.width : bounds.height) - gap) * ratio
      let (head, rest) = bounds.divided(atDistance: gap > 0 ? share.rounded() : share, from: edge)
      let tail = rest.divided(atDistance: gap, from: edge).remainder

      return first.frames(in: head, gap: gap) + second.frames(in: tail, gap: gap)
    }
  }
}

extension RexSplit: Decodable {
  private enum CodingKeys: String, CodingKey { case pane, split }

  private nonisolated struct Split: Decodable {
    let direction: String
    let ratio: Double
    let before: RexSplit
    let after: RexSplit
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    guard let split = try container.decodeIfPresent(Split.self, forKey: .split) else {
      self = .pane(try container.decode(String.self, forKey: .pane))

      return
    }

    self = .split(
      split.direction == "vertical" ? .down : .across, ratio: split.ratio, first: split.before, second: split.after)
  }
}

public enum RexPaneMove: Equatable, Sendable {
  case split(onto: String, side: RexDropSide)
  case breakOut
  case putBack
  case reorder(window: String, onto: String, order: [String])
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

  public func move(of block: String, ontoTab target: String) -> RexPaneMove? {
    guard let own = window(holding: block), own.panes.count == 1,
      let order = RexOrder.drop(windows.map(\.id), own.id, onto: target)
    else { return nil }

    return .reorder(window: own.id, onto: target, order: order)
  }

  public func breaksOut(_ block: String) -> Bool {
    guard let window = window(holding: block) else { return false }

    let tiled = window.panes.filter { !$0.floating }

    return tiled.count > 1 && tiled.contains { $0.id == block }
  }

  public func layout(after move: RexPaneMove, of block: String) -> [RexTile]? {
    switch move {
    case .putBack, .reorder:
      return nil
    case .breakOut:
      return [RexTile(id: block, frame: RexSplit.whole, floating: false)]
    case .split(let target, let side):
      guard let window = window(holding: target), let rest = window.layout?.removing(block) else { return nil }

      let shown = Set(window.panes.map(\.id) + [block])

      return rest.inserting(block, onto: target, side: side).frames().filter { shown.contains($0.id) }.map {
        RexTile(id: $0.id, frame: $0.frame, floating: false)
      }
        + window.panes.filter { $0.floating && $0.id != block }.map {
          RexTile(id: $0.id, frame: $0.frame(in: RexSplit.whole.size), floating: true)
        }
    }
  }
}
