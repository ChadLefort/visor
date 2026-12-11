import Foundation

public enum ProjectOrder {
  public struct Move: Codable, Sendable, Hashable {
    public let path: String
    public let target: String
    public let place: Order.Place

    public init(path: String, _ placement: Order.Placement) {
      self.path = path
      target = placement.target
      place = placement.place
    }
  }

  public static func pinGroups(_ order: [String], pinned: [String]) -> [[String]] {
    [order.filter(pinned.contains), order.filter { !pinned.contains($0) }]
  }

  public static func move(_ groups: [[String]], _ move: Move) -> [String]? {
    Order.moveWithin(groups, move.path, Order.Placement(target: move.target, place: move.place))?.flatMap(\.self)
  }
}

extension VisorClient {
  public func moveProject(_ move: ProjectOrder.Move) async throws {
    try await send("/api/projects/move", move)
  }
}
