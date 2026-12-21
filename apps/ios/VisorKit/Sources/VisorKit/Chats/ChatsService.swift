import Foundation

public enum ChatsService {
  public static let root = QueryKey("chats")

  public static func conversation(_ key: String) -> QueryKey { QueryKey("conversation", key) }

  public static func links(of key: String) -> Query<TicketLinks> {
    .get(
      conversation(key).appending("links"), VisorClient.conversationPath(key, "links"),
      fresh: Contract.shared.queryTiming.conversation.fresh, saved: false)
  }

  public static func planning(_ key: String) -> Query<LinkedPlanning> {
    .get(
      conversation(key).appending("planning"), "/api/planning/\(VisorClient.escape(key))",
      fresh: Contract.shared.queryTiming.conversation.fresh, saved: false)
  }

  public static func cacheMisses(_ key: String) -> Query<CacheMisses> {
    .get(
      conversation(key).appending("cache-misses"), VisorClient.conversationPath(key, "cache-misses"),
      fresh: Contract.shared.queryTiming.conversation.fresh, saved: false)
  }

  public static func earlier(_ key: String, pages: Int) -> Query<(messages: [Message], more: Bool)> {
    Query(conversation(key).appending("earlier", String(pages)), fresh: Contract.shared.queryTiming.conversation.fresh)
    {
      try await $0.earlierMessages(key, pages: pages)
    }
  }

  public static func agentTranscript(_ id: String, in key: String) -> Query<AgentTranscript> {
    Query(conversation(key).appending("agents", id)) { try await $0.agentTranscript(id, in: key) }
  }

  public static let dashboard = Query<Dashboard>.get(QueryKey("dashboard"), "/api/dashboard")

  private static let archivedPath = "/api/conversations/archived"
  private static let archivePath = "/api/conversations/archive"

  private nonisolated struct Page: Decodable, Sendable { let items: [Ticket] }

  public static func archived(matching query: String? = nil) -> Query<[Ticket]> {
    .get(
      root.appending("archived", query ?? ""),
      query.map { VisorClient.path(archivedPath, ["q": $0]) } ?? archivedPath, as: Page.self,
      saved: query == nil
    ) { $0.items }
  }

  public static func archive(_ key: String, _ archived: Bool) -> Mutation<Void> {
    Mutation { try await $0.send(archivePath, ["key": JSONValue.string(key), "archived": .bool(archived)]) }
      .editing { store in
        store.update(dashboard) { dashboard in
          dashboard.tickets.removeAll { $0.key == key }
          dashboard.chats?.removeAll { $0.key == key }
          dashboard.archivedCount = max(dashboard.archivedCount + (archived ? 1 : -1), 0)
        }

        if !archived { store.update(Self.archived()) { $0.removeAll { $0.key == key } } }
      }
      .invalidating(root.appending("archived"))
  }

  public static func archived(linkedTo target: String) -> Query<[Ticket]> {
    .get(
      root.appending("archived", "linked", target), VisorClient.path(archivedPath, ["linked": target]), as: Page.self,
      saved: false
    ) { $0.items }
  }
}
