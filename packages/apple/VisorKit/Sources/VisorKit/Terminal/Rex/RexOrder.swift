public enum RexOrder {
  public static func sorted<Item>(_ items: [Item], by saved: [String], id: (Item) -> String) -> [Item] {
    let places = items.map { saved.firstIndex(of: id($0)) ?? saved.count }

    return items.indices.sorted { (places[$0], $0) < (places[$1], $1) }.map { items[$0] }
  }

  public static func place(_ order: [String], _ id: String, beside target: String, after: Bool) -> [String]? {
    guard id != target, order.contains(id), order.contains(target) else { return nil }

    var moved = order.filter { $0 != id }
    let at = moved.firstIndex(of: target) ?? moved.endIndex

    moved.insert(id, at: after ? at + 1 : at)

    return moved == order ? nil : moved
  }

  public static func drop(_ order: [String], _ id: String, onto target: String) -> [String]? {
    guard let from = order.firstIndex(of: id), let to = order.firstIndex(of: target) else { return nil }

    return place(order, id, beside: target, after: from < to)
  }

  public static func step(_ order: [String], _ id: String, by step: Int, among shown: [String]) -> [String]? {
    guard let at = shown.firstIndex(of: id), shown.indices.contains(at + step) else { return nil }

    return place(order, id, beside: shown[at + step], after: step > 0)
  }

  // oxlint-disable-next-line visor/comments -- how Rex's move action places an item
  // Rex places an item before the one it names, or at the end when it names none.
  public static func before(_ id: String, in order: [String]) -> String? {
    guard let at = order.firstIndex(of: id), order.indices.contains(at + 1) else { return nil }

    return order[at + 1]
  }
}
