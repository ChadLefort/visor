import Foundation

public struct ConversationFilter: Decodable, Hashable, Identifiable, Sendable {
  public let id: String
  public let label: String
  public let group: String
  let match: String
  let origin: String?
  let source: String?

  public static var chats: [ConversationFilter] { Contract.shared.chatFilters }
  public static var work: [ConversationFilter] { Contract.shared.conversationFilters }

  public func keeps(_ item: Ticket, waiting: Set<String>) -> Bool {
    switch match {
    case "attention": waiting.contains(item.key)
    case "running": item.status == .running
    case "completed": item.status == .completed
    case "chat": item.isChat
    case "ticket": !item.isChat
    case "source": item.source == source
    case "linked": item.isChat && (item.linkedTicket != nil || item.pullRequest != nil)
    default: item.isChat && item.origin == origin
    }
  }
}

extension Set<ConversationFilter> {
  public func keeps(_ item: Ticket, waiting: Set<String>) -> Bool {
    Dictionary(grouping: self, by: \.group).values.allSatisfy { group in
      group.contains { $0.keeps(item, waiting: waiting) }
    }
  }
}
