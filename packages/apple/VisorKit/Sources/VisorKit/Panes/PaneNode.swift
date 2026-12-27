import Foundation

public struct PaneID: Hashable, Codable, Sendable {
  public let raw: String

  public init(_ raw: String) { self.raw = raw }

  public init() { raw = String(UUID().uuidString.replacing("-", with: "").prefix(8)).lowercased() }

  public init(from decoder: any Decoder) throws { raw = try decoder.singleValueContainer().decode(String.self) }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()

    try container.encode(raw)
  }
}

public enum PaneAxis: String, Codable, Sendable {
  case row, column
}

public enum PaneSide: String, Codable, Sendable, CaseIterable {
  case left, right, up, down

  public var axis: PaneAxis { self == .left || self == .right ? .row : .column }

  var leading: Bool { self == .left || self == .up }

  public var opposite: PaneSide {
    switch self {
    case .left: .right
    case .right: .left
    case .up: .down
    case .down: .up
    }
  }
}

public indirect enum PaneNode: Codable, Equatable, Sendable {
  case leaf(PaneID)
  case split(axis: PaneAxis, children: [PaneNode], shares: [Double])

  public var leaves: [PaneID] {
    switch self {
    case .leaf(let pane): [pane]
    case .split(_, let children, _): children.flatMap(\.leaves)
    }
  }

  public func normalized() -> PaneNode {
    guard case .split(let axis, let children, let shares) = self else { return self }

    let usable = shares.count == children.count && shares.allSatisfy { $0 > 0 && $0.isFinite }
    let own = usable ? shares : Array(repeating: 1, count: children.count)
    var flat: [(PaneNode, Double)] = []

    for (child, share) in zip(children.map { $0.normalized() }, own) {
      if case .split(axis, let inner, let innerShares) = child {
        flat += zip(inner, innerShares.map { $0 * share })
      } else {
        flat.append((child, share))
      }
    }

    if flat.count == 1 { return flat[0].0 }

    let total = flat.reduce(0) { $0 + $1.1 }

    return .split(
      axis: axis, children: flat.map(\.0), shares: flat.map { ($1 / total * 1_000_000).rounded() / 1_000_000 })
  }

  public func turned() -> PaneNode {
    guard case .split(let axis, let children, let shares) = self else { return self }

    return .split(axis: axis == .row ? .column : .row, children: children.map { $0.turned() }, shares: shares)
  }

  func inserting(_ new: PaneID, beside target: PaneID, _ side: PaneSide, share: Double = 0.5) -> PaneNode {
    switch self {
    case .leaf(target):
      let pair: [PaneNode] = side.leading ? [.leaf(new), self] : [self, .leaf(new)]

      return .split(axis: side.axis, children: pair, shares: side.leading ? [share, 1 - share] : [1 - share, share])
    case .leaf:
      return self
    case .split(let axis, let children, let shares):
      guard axis == side.axis, let index = children.firstIndex(of: .leaf(target)) else {
        return .split(
          axis: axis, children: children.map { $0.inserting(new, beside: target, side, share: share) }, shares: shares)
      }

      var nodes = children
      var parts = shares
      let taken = shares[index] * share

      parts[index] -= taken
      nodes.insert(.leaf(new), at: side.leading ? index : index + 1)
      parts.insert(taken, at: side.leading ? index : index + 1)

      return .split(axis: axis, children: nodes, shares: parts)
    }
  }

  func inserting(_ new: PaneID, along side: PaneSide) -> PaneNode {
    guard case .split(side.axis, let children, let shares) = self else {
      let pair: [PaneNode] = side.leading ? [.leaf(new), self] : [self, .leaf(new)]

      return .split(axis: side.axis, children: pair, shares: side.leading ? [1.0 / 3, 2.0 / 3] : [2.0 / 3, 1.0 / 3])
    }

    let share = 1 / Double(children.count + 1)
    let rest = shares.map { $0 * (1 - share) }

    return side.leading
      ? .split(axis: side.axis, children: [.leaf(new)] + children, shares: [share] + rest)
      : .split(axis: side.axis, children: children + [.leaf(new)], shares: rest + [share])
  }

  func removing(_ pane: PaneID) -> PaneNode? {
    switch self {
    case .leaf(pane): return nil
    case .leaf: return self
    case .split(let axis, let children, let shares):
      let kept = zip(children, shares).compactMap { child, share in child.removing(pane).map { ($0, share) } }

      return kept.isEmpty ? nil : .split(axis: axis, children: kept.map(\.0), shares: kept.map(\.1))
    }
  }

  func replacing(_ pane: PaneID, with new: PaneID) -> PaneNode {
    switch self {
    case .leaf(pane): .leaf(new)
    case .leaf: self
    case .split(let axis, let children, let shares):
      .split(axis: axis, children: children.map { $0.replacing(pane, with: new) }, shares: shares)
    }
  }

  func changing(at path: ArraySlice<Int>, _ change: (PaneAxis, [PaneNode], [Double]) -> [Double]) -> PaneNode {
    guard case .split(let axis, let children, let shares) = self else { return self }

    guard let step = path.first else {
      return .split(axis: axis, children: children, shares: change(axis, children, shares))
    }

    guard children.indices.contains(step) else { return self }

    var nodes = children

    nodes[step] = children[step].changing(at: path.dropFirst(), change)

    return .split(axis: axis, children: nodes, shares: shares)
  }

  func swappingSides(of index: Int, at path: ArraySlice<Int>) -> PaneNode {
    guard case .split(let axis, var children, var shares) = self else { return self }

    if let step = path.first {
      guard children.indices.contains(step) else { return self }

      children[step] = children[step].swappingSides(of: index, at: path.dropFirst())
    } else if children.indices.contains(index + 1) {
      children.swapAt(index, index + 1)
      shares.swapAt(index, index + 1)
    }

    return .split(axis: axis, children: children, shares: shares)
  }

  func evened() -> PaneNode {
    guard case .split(let axis, let children, _) = self else { return self }

    let share = 1 / Double(children.count)

    return .split(axis: axis, children: children.map { $0.evened() }, shares: children.map { _ in share })
  }

  func least(along axis: PaneAxis, gap: Double, pane: Double) -> Double {
    guard case .split(let own, let children, _) = self else { return pane }

    let each = children.map { $0.least(along: axis, gap: gap, pane: pane) }

    return own == axis ? each.reduce(0, +) + gap * Double(children.count - 1) : each.max() ?? pane
  }
}
