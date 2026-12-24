import CoreGraphics
import Foundation

public struct PaneDivider: Equatable, Sendable {
  public let path: [Int]
  public let index: Int
  public let axis: PaneAxis
  public let frame: CGRect
  public let start: Double
  public let end: Double
  public let leastLeading: Double
  public let leastTrailing: Double

  public var middle: Double { axis == .row ? frame.midX : frame.midY }

  public func share(at position: Double, gap: Double) -> Double {
    let room = end - start - gap

    guard room > 0 else { return 0.5 }

    let low = min(leastLeading / room, 0.5)
    let high = max(1 - leastTrailing / room, 0.5)

    return min(max((position - gap / 2 - start) / room, low), high)
  }

  public func position(of share: Double, gap: Double) -> Double { start + gap / 2 + (end - start - gap) * share }
}

public struct PaneFrames: Equatable, Sendable {
  public static let gap = 8.0

  public static func lerp(_ from: CGRect, to: CGRect, by part: Double) -> CGRect {
    CGRect(
      x: from.minX + (to.minX - from.minX) * part,
      y: from.minY + (to.minY - from.minY) * part,
      width: from.width + (to.width - from.width) * part,
      height: from.height + (to.height - from.height) * part)
  }

  // oxlint-disable-next-line visor/comments -- CGPath traps when the corners are bigger than half the rectangle
  /// What is left to see of a pane behind the ones in front of it, or nil when none of them covers any of it.
  public static func uncovered(_ frame: CGRect, by front: [CGRect], radius: Double) -> CGPath? {
    let over = front.filter { !$0.intersection(frame).isEmpty }

    return over.isEmpty ? nil : over.reduce(shape(frame, radius: radius)) { $0.subtracting(shape($1, radius: radius)) }
  }

  public static func shape(_ frame: CGRect, radius: Double) -> CGPath {
    let corner = min(radius, frame.width / 2, frame.height / 2)

    return CGPath(roundedRect: frame, cornerWidth: corner, cornerHeight: corner, transform: nil)
  }

  public let panes: [PaneID: CGRect]
  public let dividers: [PaneDivider]

  public static func solve(_ root: PaneNode, in bounds: CGRect, gap: Double, least: CGSize) -> PaneFrames {
    var panes: [PaneID: CGRect] = [:]
    var dividers: [PaneDivider] = []

    place(root, in: bounds, path: [], Solving(gap: gap, least: least), &panes, &dividers)

    return PaneFrames(panes: panes, dividers: dividers)
  }

  public func neighbor(of pane: PaneID, _ side: PaneSide, recent: [PaneID]) -> PaneID? {
    Self.neighbor(of: pane, side, in: panes, recent: recent)
  }

  public static func neighbor<ID: Hashable>(
    of item: ID, _ side: PaneSide, in frames: [ID: CGRect], recent: [ID]
  ) -> ID? {
    guard let from = frames[item] else { return nil }

    let reach = frames.compactMap { id, frame -> Reach<ID>? in
      guard id != item else { return nil }

      let row = side.axis == .row
      let distance: Double =
        switch side {
        case .left: from.minX - frame.maxX
        case .right: frame.minX - from.maxX
        case .up: from.minY - frame.maxY
        case .down: frame.minY - from.maxY
        }
      let shared =
        row
        ? min(from.maxY, frame.maxY) - max(from.minY, frame.minY)
        : min(from.maxX, frame.maxX) - max(from.minX, frame.minX)

      return distance > -1 && shared > 0
        ? Reach(
          pane: id, distance: distance, shared: shared, age: recent.firstIndex(of: id) ?? .max,
          start: row ? frame.minY : frame.minX) : nil
    }

    guard let nearest = reach.map(\.distance).min() else { return nil }

    return reach.filter { $0.distance - nearest < 1 }
      .min { ($1.shared, $0.age, $0.start) < ($0.shared, $1.age, $1.start) }?
      .pane
  }

  private struct Reach<ID> {
    let pane: ID
    let distance: Double
    let shared: Double
    let age: Int
    let start: Double
  }

  private struct Solving {
    let gap: Double
    let least: CGSize
  }

  private static func place(
    _ node: PaneNode, in bounds: CGRect, path: [Int], _ solving: Solving, _ panes: inout [PaneID: CGRect],
    _ dividers: inout [PaneDivider]
  ) {
    switch node {
    case .leaf(let pane):
      panes[pane] = bounds
    case .split(let axis, let children, let shares):
      let row = axis == .row
      let gap = solving.gap
      let origin = row ? bounds.minX : bounds.minY
      let room = (row ? bounds.width : bounds.height) - gap * Double(children.count - 1)
      let least = row ? solving.least.width : solving.least.height
      var edges: [(start: Double, end: Double)] = []
      var taken = 0.0

      for (index, share) in shares.enumerated() {
        let start = (origin + taken * room).rounded() + gap * Double(index)

        taken += share

        let end =
          index == shares.count - 1
          ? origin + room + gap * Double(index) : (origin + taken * room).rounded() + gap * Double(index)

        edges.append((start, end))
      }

      for (index, child) in children.enumerated() {
        let edge = edges[index]
        let frame =
          row
          ? CGRect(x: edge.start, y: bounds.minY, width: edge.end - edge.start, height: bounds.height)
          : CGRect(x: bounds.minX, y: edge.start, width: bounds.width, height: edge.end - edge.start)

        place(child, in: frame, path: path + [index], solving, &panes, &dividers)

        guard index + 1 < children.count else { continue }

        let bar =
          row
          ? CGRect(x: edge.end, y: bounds.minY, width: gap, height: bounds.height)
          : CGRect(x: bounds.minX, y: edge.end, width: bounds.width, height: gap)

        dividers.append(
          PaneDivider(
            path: path, index: index, axis: axis, frame: bar, start: edge.start, end: edges[index + 1].end,
            leastLeading: child.least(along: axis, gap: gap, pane: least),
            leastTrailing: children[index + 1].least(along: axis, gap: gap, pane: least)))
      }
    }
  }
}
