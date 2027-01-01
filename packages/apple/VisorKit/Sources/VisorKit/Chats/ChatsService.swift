import Foundation

public enum ChatsService {
  public static let root = QueryKey("chats")

  static let archivedRoot = root.appending("archived")

  static let conversations = QueryKey("conversation")

  public static func conversation(_ key: String) -> QueryKey { conversations.appending(key) }

  public static func links(of key: String) -> Query<TicketLinks> {
    .get(
      conversation(key).appending("links"), VisorClient.conversationPath(key, "links"),
      fresh: Contract.shared.queryTiming.conversation.fresh, saved: false)
  }

  public static func snapshot(_ key: String) -> Query<ConversationSnapshot> {
    .get(
      conversation(key).appending("snapshot"), VisorClient.conversationPath(key),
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

  public static func earlier(_ key: String, before: String) -> Query<EarlierMessages> {
    Query(conversation(key).appending("earlier", before), fresh: Contract.shared.queryTiming.conversation.fresh) {
      try await $0.earlierMessages(key, before: before)
    }
  }

  public static func agentTranscript(_ id: String, in key: String) -> Query<AgentTranscript> {
    Query(conversation(key).appending("agents", id)) { try await $0.agentTranscript(id, in: key) }
  }

  public static let dashboard = Query<Dashboard>.get(
    QueryKey("dashboard"), "/api/dashboard", fresh: Contract.shared.queryTiming.streamed.fresh)

  private static let archivedPath = "/api/conversations/archived"
  private static let archivePath = "/api/conversations/archive"
  fileprivate static let archivedPrefetch = 10

  public static func archivedPages(matching query: String? = nil) -> PagedQuery<ArchivedPage> {
    let trimmed = query?.trimmingCharacters(in: .whitespacesAndNewlines)
    let filter = trimmed?.isEmpty == false ? trimmed : nil

    return PagedQuery(archivedRoot.appending("pages", filter ?? ""), next: \.next) { client, cursor in
      var params: [(key: String, value: String)] = []

      if let filter { params.append(("q", filter)) }
      if let cursor { params.append(("cursor", cursor)) }

      let path = params.isEmpty ? archivedPath : VisorClient.path(archivedPath, params)

      return try await client.get(path)
    }
  }

  public static func archived(matching query: String) -> Query<[Ticket]> {
    .get(
      archivedRoot.appending(query), VisorClient.path(archivedPath, ["q": query]), as: ArchivedPage.self,
      saved: false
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

        if !archived {
          store.update(Self.archivedPages()) { pages in
            var removed = false

            for index in pages.indices {
              let before = pages[index].items.count

              pages[index].items.removeAll { $0.key == key }

              if pages[index].items.count < before { removed = true }
            }

            if removed {
              for index in pages.indices { pages[index].total = max(pages[index].total - 1, 0) }
            }
          }
        }
      }
      .invalidating(archivedRoot)
  }

  public static func archived(keys: [String]) -> [Query<[Ticket]>] {
    let most = Contract.shared.limits.archivedKeys

    return stride(from: 0, to: keys.count, by: most).map { start in
      let asked = keys[start..<min(start + most, keys.count)].map { (key: "keys", value: $0) }

      return .get(
        archivedRoot.appending("keys", asked.map(\.value).joined(separator: " ")),
        VisorClient.path(archivedPath, asked), as: ArchivedPage.self, saved: false
      ) { $0.items }
    }
  }

  public static func archived(linkedTo target: String) -> Query<[Ticket]> {
    .get(
      archivedRoot.appending("linked", target), VisorClient.path(archivedPath, ["linked": target]),
      as: ArchivedPage.self, saved: false
    ) { $0.items }
  }
}

public struct ArchivedPage: Decodable, Sendable, Equatable {
  public var items: [Ticket]
  public var total: Int
  public var next: String?
}

extension Pages where Page == ArchivedPage {
  public var items: [Ticket] {
    var seen: Set<String> = []
    var result: [Ticket] = []

    for page in pages {
      for item in page.items where seen.insert(item.key).inserted {
        result.append(item)
      }
    }

    return result
  }

  public var total: Int? { pages.last?.total }

  public func shouldLoadMore(at item: Ticket, in items: [Ticket]) -> Bool {
    guard !ended, !fetching, problem == nil else { return false }

    return items.suffix(ChatsService.archivedPrefetch).contains { $0.key == item.key }
  }
}
