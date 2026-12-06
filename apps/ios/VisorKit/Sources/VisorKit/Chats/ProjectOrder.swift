import Foundation

public enum ProjectOrder {
  public struct Move: Codable, Sendable, Hashable {
    public enum Place: String, Codable, Sendable {
      case before, after
    }

    public let path: String
    public let target: String
    public let place: Place

    public init(path: String, target: String, place: Place) {
      self.path = path
      self.target = target
      self.place = place
    }
  }

  public static func move(_ order: [String], pinned: [String], _ move: Move) -> [String]? {
    guard move.path != move.target, order.contains(move.path), order.contains(move.target),
      pinned.contains(move.path) == pinned.contains(move.target)
    else { return nil }

    var rest = order.filter { $0 != move.path }
    let at = rest.firstIndex(of: move.target) ?? rest.endIndex

    rest.insert(move.path, at: move.place == .after ? at + 1 : at)

    return rest
  }

  public static func drop(_ order: [String], path: String, onto target: String) -> Move {
    let below = (order.firstIndex(of: path) ?? 0) < (order.firstIndex(of: target) ?? 0)

    return Move(path: path, target: target, place: below ? .after : .before)
  }

  public static func step(_ order: [String], pinned: [String], path: String, by step: Int) -> Move? {
    guard let at = order.firstIndex(of: path), order.indices.contains(at + step) else { return nil }

    let next = Move(path: path, target: order[at + step], place: step < 0 ? .before : .after)

    return move(order, pinned: pinned, next) == nil ? nil : next
  }
}

extension VisorClient {
  public func moveProject(_ move: ProjectOrder.Move) async throws {
    try await send("/api/projects/move", move)
  }
}
