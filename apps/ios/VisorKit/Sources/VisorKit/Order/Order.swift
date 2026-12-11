import Foundation

public enum Order {
  public enum Place: String, Codable, Sendable {
    case before, after
  }

  public struct Placement: Codable, Sendable, Hashable {
    public let target: String
    public let place: Place

    public init(target: String, place: Place) {
      self.target = target
      self.place = place
    }
  }

  public static func moveWithin(_ groups: [[String]], _ item: String, _ placement: Placement) -> [[String]]? {
    guard let index = groups.firstIndex(where: { $0.contains(item) }), item != placement.target,
      groups[index].contains(placement.target)
    else { return nil }

    var moved = groups[index].filter { $0 != item }
    let at = moved.firstIndex(of: placement.target) ?? moved.endIndex

    moved.insert(item, at: placement.place == .after ? at + 1 : at)

    var next = groups

    next[index] = moved

    return next
  }

  public static func dropPlacement(_ groups: [[String]], _ item: String, onto target: String) -> Placement? {
    let group = groups.first { $0.contains(item) } ?? []
    let below = (group.firstIndex(of: item) ?? -1) < (group.firstIndex(of: target) ?? -1)
    let placement = Placement(target: target, place: below ? .after : .before)

    return moveWithin(groups, item, placement) == nil ? nil : placement
  }

  public static func rowDrop(
    _ pinned: [String], _ sections: [[String]], _ item: String, onto target: String?
  )
    -> Placement?
  {
    let fromSection = !pinned.contains(item) && sections.contains { $0.contains(item) }

    guard let target else { return fromSection ? pinned.first.map { Placement(target: $0, place: .before) } : nil }

    if fromSection && pinned.contains(target) { return Placement(target: target, place: .before) }

    return dropPlacement([pinned] + sections, item, onto: target)
  }

  public static func stepPlacement(_ groups: [[String]], _ item: String, by step: Int) -> Placement? {
    let group = groups.first { $0.contains(item) } ?? []

    guard let at = group.firstIndex(of: item), group.indices.contains(at + step) else { return nil }

    return Placement(target: group[at + step], place: step < 0 ? .before : .after)
  }
}
