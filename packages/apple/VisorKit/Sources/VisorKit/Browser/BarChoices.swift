import Foundation

public protocol BarItem: Identifiable where ID == String {
  var slots: Int { get }
  var isExtension: Bool { get }
}

public struct BarChoices: Codable, Equatable, Sendable {
  private var order: [String] = []
  private var hidden: Set<String> = []

  public init() {}

  public func shows(_ id: String) -> Bool { !hidden.contains(id) }

  public mutating func turn(_ id: String, on: Bool) {
    if on { hidden.remove(id) } else { hidden.insert(id) }
  }

  public mutating func arrange(_ ids: [String]) { order = ids }

  public func arranged<Item: BarItem>(_ items: [Item]) -> [Item] {
    let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })

    return items.enumerated()
      .sorted { (rank[$0.element.id] ?? order.count + $0.offset) < (rank[$1.element.id] ?? order.count + $1.offset) }
      .map(\.element)
  }

  public func fit<Item: BarItem>(_ items: [Item], slots: Int) -> (shown: [Item], rest: [Item]) {
    let fitted = split(arranged(items), slots: slots)

    return fitted.rest.contains(where: \.isExtension) ? split(arranged(items), slots: slots - 1) : fitted
  }

  private func split<Item: BarItem>(_ items: [Item], slots: Int) -> (shown: [Item], rest: [Item]) {
    var left = slots
    var shown: [Item] = []
    var rest: [Item] = []

    for item in items {
      if shows(item.id), item.slots <= left {
        shown.append(item)
        left -= item.slots
      } else {
        rest.append(item)
      }
    }

    return (shown, rest)
  }
}
