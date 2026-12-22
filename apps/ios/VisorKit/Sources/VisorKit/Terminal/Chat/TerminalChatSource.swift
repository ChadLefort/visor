import Foundation

public enum TerminalChatSource: Hashable, Sendable {
  case rex(session: String, block: String)
  case shell(String)

  private var base: String {
    switch self {
    case .rex(let session, let block):
      "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))"
    case .shell(let id): "/api/terminals/\(VisorClient.escape(id))"
    }
  }

  public func chatPath(sessionId: String? = nil, agentId: String? = nil, limit: Int? = nil) -> String {
    let optional: [(key: String, value: String?)] = [
      ("sessionId", sessionId), ("agentId", agentId), ("limit", limit.map { String($0) }),
    ]
    let query = optional.compactMap { pair -> (key: String, value: String)? in
      guard let value = pair.value, !value.isEmpty else { return nil }

      return (pair.key, value)
    }

    return query.isEmpty ? "\(base)/chat/events" : VisorClient.path("\(base)/chat/events", query)
  }

  public func chatStream(
    _ client: VisorClient, sessionId: String? = nil, agentId: String? = nil, limit: Int? = nil
  ) -> LiveStream {
    LiveStream(client: client, path: chatPath(sessionId: sessionId, agentId: agentId, limit: limit))
  }

  public func composer(_ client: VisorClient) async throws -> PaneComposer {
    try await client.get("\(base)/composer")
  }
}

extension TerminalChatSnapshot {
  public init?(_ event: ServerSentEvent) {
    guard event.event == Contract.shared.terminal.chatEvents.snapshot,
      let snapshot = try? VisorClient.decoder.decode(Self.self, from: Data(event.data.utf8))
    else { return nil }

    self = snapshot
  }
}
