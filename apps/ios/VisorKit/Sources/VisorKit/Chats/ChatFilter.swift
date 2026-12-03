import Foundation

public struct ChatFilter: Decodable, Hashable, Identifiable, Sendable {
  public let id: String
  public let label: String
  public let group: String
  let match: String
  let origin: String?

  public static var all: [ChatFilter] { Contract.shared.chatFilters }

  public static var groups: [String] {
    all.reduce(into: []) { groups, filter in
      if !groups.contains(filter.group) { groups.append(filter.group) }
    }
  }

  public static func named(_ id: String) -> ChatFilter? { all.first { $0.id == id } }

  public func keeps(_ item: Ticket) -> Bool {
    switch match {
    case "running": item.status == .running
    case "linked": item.isChat && (item.linkedTicket != nil || item.pullRequest != nil)
    default: item.isChat && item.origin == origin
    }
  }

  public static func apply(_ chosen: Set<ChatFilter>, to items: [Ticket]) -> [Ticket] {
    let groups = groups.map { group in chosen.filter { $0.group == group } }.filter { !$0.isEmpty }

    return items.filter { item in groups.allSatisfy { group in group.contains { $0.keeps(item) } } }
  }
}
