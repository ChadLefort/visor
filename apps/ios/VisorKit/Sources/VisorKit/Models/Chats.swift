import Foundation

/// Who's signed in, from `GET /api/session`.
public struct Owner: Decodable, Sendable, Hashable {
  public let username: String
  public let name: String

  public var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
  public var initials: String { name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined() }
}

/// Whether this phone is signed in, and as whom.
public struct SessionState: Decodable, Sendable {
  public let authenticated: Bool
  public let owner: Owner?
}

/// A change to a chat's Jira tickets or pull requests, as `POST /api/tickets/:key/links` takes it
/// (the web's `chatLinkBody`): a ticket joins beside the ones linked, and each comes off on its own.
public enum ChatLinkChange: Encodable, Sendable, Hashable {
  case ticket(key: String, summary: String?, set: Bool)
  case pull(url: String, set: Bool)

  private struct Linked: Encodable {
    let key: String
    let summary: String?
  }

  private enum CodingKeys: String, CodingKey { case linkedTickets, unlinkTicket, pullRequest, unlinkPullRequest }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .ticket(let key, let summary, true):
      try container.encode([Linked(key: key, summary: shortSummary(summary))], forKey: .linkedTickets)
    case .ticket(let key, _, false): try container.encode(key, forKey: .unlinkTicket)
    case .pull(let url, true): try container.encode(url, forKey: .pullRequest)
    case .pull(let url, false): try container.encode(url, forKey: .unlinkPullRequest)
    }
  }
}

// A ticket's summary as a link keeps it: no longer than the server takes, and none when it's empty.
private func shortSummary(_ summary: String?) -> String? {
  summary.flatMap { $0.isEmpty ? nil : String($0.prefix(ServerLimits.server.ticketSummary)) }
}

/// The Jira tickets and pull requests a new chat starts with, as `ItemLinksSchema` takes them: the
/// first of each in the single field older Visors read too, the rest beside it.
public struct NewChatLinks: Encodable, Sendable, Hashable {
  struct Ticket: Encodable, Sendable, Hashable {
    let key: String
    let summary: String?
  }

  var linkedTicket: Ticket?
  var linkedTickets: [Ticket]?
  var pullRequest: String?
  var pullRequests: [String]?

  /// Nil with nothing linked.
  public init?(tickets: [(key: String, summary: String?)], pulls: [String]) {
    let linked = tickets.map { ticket in
      Ticket(key: ticket.key, summary: shortSummary(ticket.summary))
    }

    guard !linked.isEmpty || !pulls.isEmpty else { return nil }

    linkedTicket = linked.first
    linkedTickets = linked.count > 1 ? Array(linked.dropFirst()) : nil
    pullRequest = pulls.first
    pullRequests = pulls.count > 1 ? Array(pulls.dropFirst()) : nil
  }
}

/// The todo or event a new chat is about, `PlanningSourceSchema`.
public struct PlanningSource: Encodable, Sendable, Hashable {
  /// todo or event.
  public let kind: String
  public let id: String

  public init(kind: String, id: String) {
    self.kind = kind
    self.id = id
  }
}

/// A chat to start, as `POST /api/chats` takes one.
public struct NewChat: Encodable, Sendable {
  public var content: String
  public var links: NewChatLinks?
  public var planningSource: PlanningSource?
  public var images: [ImageAttachment]?
  public var folder: String?
  public var mode = "folder"
  public var agent: AgentSettings?
  /// The conversation a side chat is asked from, which the server reads as its background.
  public var sideOf: String?

  public init(
    content: String, links: NewChatLinks? = nil, planningSource: PlanningSource? = nil,
    images: [ImageAttachment]? = nil, folder: String? = nil, agent: AgentSettings? = nil, sideOf: String? = nil
  ) {
    self.content = content
    self.links = links
    self.planningSource = planningSource
    self.images = images
    self.folder = folder
    self.agent = agent
    self.sideOf = sideOf
  }
}

/// The model a conversation runs on, and how hard it thinks.
public struct AgentSettings: Encodable, Sendable, Hashable {
  public let provider: String
  public let modelId: String
  public let thinkingLevel: ThinkingLevel
  public var fast: Bool?

  public init(provider: String, modelId: String, thinkingLevel: ThinkingLevel, fast: Bool? = nil) {
    self.provider = provider
    self.modelId = modelId
    self.thinkingLevel = thinkingLevel
    self.fast = fast
  }
}

public struct StartedChat: Decodable, Sendable {
  public let key: String
  public let summary: String
}

extension VisorClient {
  /// `/api/tickets/<key>/<action>`, where a conversation is read and changed.
  public static func conversationPath(_ key: String, _ action: String) -> String {
    "/api/tickets/\(escape(key))/\(action)"
  }

  public func startChat(_ chat: NewChat) async throws -> StartedChat {
    try await post("/api/chats", chat)
  }

  /// Sends the owner's message, or answers the question it waits on.
  public func sendMessage(_ text: String, images: [ImageAttachment]? = nil, to key: String) async throws {
    nonisolated struct Message: Encodable {
      let content: String
      let images: [ImageAttachment]?
      let requestId: String
    }

    try await send(
      Self.conversationPath(key, "messages"), Message(content: text, images: images, requestId: UUID().uuidString))
  }

  /// Starts the stage a conversation waits on.
  public func approve(_ key: String) async throws { try await send(Self.conversationPath(key, "approve")) }

  public func stop(_ key: String) async throws { try await send(Self.conversationPath(key, "stop")) }

  public func rename(_ key: String, to title: String) async throws {
    try await send(Self.conversationPath(key, "title"), ["title": title])
  }

  /// Stops a conversation and takes it out of the lists, as the web's Remove chat does.
  public func remove(_ key: String) async throws { try await send(Self.conversationPath(key, "remove")) }

  public func link(_ key: String, _ change: ChatLinkChange) async throws {
    try await send(Self.conversationPath(key, "links"), change)
  }

  /// Snoozes a conversation until a time, or wakes it now with nil.
  public func snooze(_ key: String, until: Date?) async throws {
    try await send(
      "/api/conversations/snooze",
      until.map { ["key": .string(key), "until": .string(ISO8601.string($0))] }
        ?? ["key": JSONValue.string(key), "seconds": .null])
  }

  public func archive(_ key: String, _ archived: Bool) async throws {
    try await send("/api/conversations/archive", ["key": JSONValue.string(key), "archived": .bool(archived)])
  }

  public func pin(_ key: String, _ pinned: Bool) async throws {
    try await send(
      "/api/pins", ["pin": JSONValue.object(["kind": .string("item"), "key": .string(key)]), "pinned": .bool(pinned)])
  }

  /// Archived conversations, the ones matching `query` once something's typed.
  public func archived(matching query: String? = nil) async throws -> [Ticket] {
    nonisolated struct Page: Decodable { let items: [Ticket] }

    let path = query.map { Self.path("/api/conversations/archived", ["q": $0]) } ?? "/api/conversations/archived"

    return try await get(path, as: Page.self).items
  }

  /// Takes a row out of Needs you, as its dismiss action describes it.
  public func dismissNeed(_ dismissal: JSONValue) async throws {
    try await send("/api/needs/dismissals", ["add": JSONValue.array([dismissal])])
  }
}
