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

private struct OutgoingMessage: Encodable {
  let content: String
  let images: [ImageAttachment]?
  // The synthesized encoding reads it, which SwiftLint's analyzer can't see.
  // swiftlint:disable:next unused_declaration
  let requestId = UUID().uuidString
}

/// A message taken back before the agent read it, for the composer.
public struct WithdrawnMessage: Decodable, Sendable {
  public let content: String
  public let images: [ImageAttachment]
}

/// A subagent an `@` can name.
public struct AgentDefinition: Decodable, Sendable, Hashable {
  public let name: String
  public let description: String
}

public struct StartedChat: Decodable, Sendable {
  public let key: String
  public let summary: String
}

extension VisorClient {
  public func session() async throws -> SessionState { try await get("/api/session") }

  public func dashboard() async throws -> Dashboard { try await get("/api/dashboard") }

  /// Needs you, its times in this phone's zone.
  public func needs() async throws -> Needs {
    try await get(Self.path("/api/needs", ["timeZone": TimeZone.current.identifier]))
  }

  /// Needs you as it changes, its times in this phone's zone; read each event with `Needs(_:)`.
  public func needsStream() -> LiveStream {
    LiveStream(client: self, path: Self.path("/api/needs/events", ["timeZone": TimeZone.current.identifier]))
  }

  /// Whether the GitHub CLI is installed where Visor runs.
  public func githubInstalled() async throws -> Bool {
    nonisolated struct Tools: Decodable { let gh: Bool }

    return try await get("/api/tools", as: Tools.self).gh
  }

  /// The owner's profile photo, which answers 404 until one's set.
  public func profilePhoto() async throws -> Data { try await download("/api/profile/photo") }

  public func usage() async throws -> [ProviderUsage] { try await get("/api/usage") }

  /// `/api/tickets/<key>/<action>`, where a conversation is read and changed.
  public static func conversationPath(_ key: String, _ action: String) -> String {
    "/api/tickets/\(escape(key))/\(action)"
  }

  public func startChat(_ chat: NewChat) async throws -> StartedChat {
    try await post("/api/chats", chat)
  }

  /// Sends the owner's message, or answers the question it waits on.
  public func sendMessage(_ text: String, images: [ImageAttachment]? = nil, to key: String) async throws {
    try await send(Self.conversationPath(key, "messages"), OutgoingMessage(content: text, images: images))
  }

  /// Older messages than the transcript shows, `pages` pages back, and whether there are more still.
  public func earlierMessages(_ key: String, pages: Int) async throws -> (messages: [Message], more: Bool) {
    nonisolated struct Page: Decodable {
      let messages: [Message]
      let earlier: Bool?
    }

    let page = try await get(Self.conversationPath(key, "earlier") + "?pages=\(pages)", as: Page.self)

    return (page.messages, page.earlier == true)
  }

  public func setMode(_ mode: WorkflowMode, of key: String) async throws {
    try await send(Self.conversationPath(key, "mode"), ["mode": mode.rawValue])
  }

  public func choose(_ settings: AgentSettings, for key: String) async throws {
    try await send(Self.conversationPath(key, "settings"), settings)
  }

  public func contextBurden(_ key: String) async throws -> ContextBurden {
    try await get(Self.conversationPath(key, "context-burden"))
  }

  /// Resolves or dismisses an agent's code comment, by `action`.
  public func changeCodeComment(_ id: String, _ action: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "code-comment"), ["action": action, "id": id])
  }

  /// Marks a conversation's finished reply read.
  public func markSeen(_ key: String, completion: String) async throws {
    try await send("/api/conversations/seen", ["key": key, "completion": completion])
  }

  /// Sends a queued message to the agent now instead of after its turn.
  public func sendNow(_ id: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "send-now"), ["id": id])
  }

  /// Takes back a message the agent hasn't read yet, answering its text and images.
  public func withdraw(_ id: String, from key: String) async throws -> WithdrawnMessage {
    try await post(Self.conversationPath(key, "withdraw"), ["id": id])
  }

  public func compact(_ key: String, instructions: String) async throws {
    try await send(Self.conversationPath(key, "compact"), instructions.isEmpty ? [:] : ["instructions": instructions])
  }

  public func addTodo(_ subject: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "todos"), ["subject": subject])
  }

  /// Runs a command in the conversation's folder, which the agent sees with its output.
  public func runShell(_ command: String, in key: String) async throws {
    nonisolated struct Input: Encodable {
      let command: String
      let shared: Bool
      let requestId: String
    }

    try await send(
      Self.conversationPath(key, "shell"),
      Input(command: command, shared: true, requestId: UUID().uuidString.lowercased()))
  }

  public func messageAgent(_ id: String, _ text: String, in key: String) async throws {
    try await send(
      Self.conversationPath(key, "agents/\(Self.escape(id))/messages"), OutgoingMessage(content: text, images: nil))
  }

  /// What a conversation links outside Visor, like web pages and packages.
  public func links(of key: String) async throws -> TicketLinks { try await get(Self.conversationPath(key, "links")) }

  /// A conversation's todos and events.
  public func planning(_ key: String) async throws -> LinkedPlanning {
    try await get("/api/planning/\(Self.escape(key))")
  }

  public func agentDefinitions() async throws -> [AgentDefinition] { try await get("/api/agent-definitions") }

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
