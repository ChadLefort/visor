import Foundation

public struct Owner: Decodable, Sendable, Hashable {
  public let username: String
  public let name: String

  public var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
}

public struct SessionState: Decodable, Sendable {
  public let authenticated: Bool
  public let owner: Owner?
  public let api: Int?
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
  var guidedReview: String?

  // oxlint-disable-next-line visor/comments -- older Visors drop the guidedReview field
  /// A guided review of `pull`, linked as a plain pull request too for Visors without the field.
  public init(guidedReview pull: String) {
    guidedReview = pull
    pullRequest = pull
  }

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

public struct PlanningSource: Encodable, Sendable, Hashable {
  /// todo or event.
  public let kind: String
  public let id: String

  public init(kind: String, id: String) {
    self.kind = kind
    self.id = id
  }
}

public struct NewChat: Encodable, Sendable {
  public var content: String
  public var links: NewChatLinks?
  public var planningSource: PlanningSource?
  public var images: [ImageAttachment]?
  public var fileMentions: [FileMention]?
  public var folder: String?
  public var mode: WorkspaceMode = .folder
  public var worktree: String?
  public var vm: RunsIn.Pick?
  public var agent: AgentSettings?
  public var sideOf: String?
  public var readMentions: Bool?
  public var context: String?

  public init(
    content: String, links: NewChatLinks? = nil, planningSource: PlanningSource? = nil,
    images: [ImageAttachment]? = nil, fileMentions: [FileMention]? = nil, folder: String? = nil,
    agent: AgentSettings? = nil, sideOf: String? = nil
  ) {
    self.content = content
    self.links = links
    self.planningSource = planningSource
    self.images = images
    self.fileMentions = fileMentions
    self.folder = folder
    self.agent = agent
    self.sideOf = sideOf
  }
}

public enum WorkspaceMode: String, Encodable, Sendable, CaseIterable {
  case folder, worktree
}

public struct AgentSettings: Codable, Sendable, Hashable {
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

  public var reference: ModelReference { ModelReference(provider: provider, modelId: modelId) }
}

private struct OutgoingMessage: Encodable {
  let content: String
  let images: [ImageAttachment]?
  var fileMentions: [FileMention]?
  var readMentions: Bool?
  // swiftlint:disable:next unused_declaration - the synthesized encoding reads it, which the analyzer can't see
  let requestId = UUID().uuidString
}

public struct WithdrawnMessage: Decodable, Sendable {
  public let content: String
  public let images: [ImageAttachment]
}

public struct AgentDefinition: Decodable, Sendable, Hashable {
  public let name: String
  public let description: String
  public let color: String?
  public let icon: String?
}

/// A page of the messages before the ones shown; `before` is where the next one starts, if there is more.
public struct EarlierMessages: Decodable, Sendable {
  public let messages: [Message]
  public let before: String?

  public init(messages: [Message], before: String? = nil) {
    self.messages = messages
    self.before = before
  }
}

public struct StartedChat: Decodable, Sendable {
  public let key: String
  public let summary: String
}

extension VisorClient {
  public static let sessionPath = "/api/session"
  public static let dashboardStreamPath = "/api/events"
  public static let toolsPath = "/api/tools"

  public func session() async throws -> SessionState {
    let state: SessionState = try await get(Self.sessionPath)

    guard (state.api ?? 0) >= Contract.shared.serverApiLevel else { throw VisorError.serverOutdated }

    return state
  }

  public func dashboardStream() -> LiveStream {
    LiveStream(client: self, path: Self.dashboardStreamPath)
  }

  public func needsStream() -> LiveStream {
    LiveStream(client: self, path: Self.path("/api/needs/events", ["timeZone": TimeZone.current.identifier]))
  }

  public func githubInstalled() async throws -> Bool {
    nonisolated struct Tools: Decodable { let gh: Bool }

    return try await get(Self.toolsPath, as: Tools.self).gh
  }

  /// Answers 404 until a photo is set.
  public func profilePhoto() async throws -> Data { try await download("/api/profile/photo") }

  public func usage() async throws -> [ProviderUsage] { try await get("/api/usage") }

  // oxlint-disable-next-line visor/comments -- server-side refresh behavior
  /// Starts a new read of every account the server hasn't asked recently, and answers before they finish.
  public func refreshUsage() async throws -> [ProviderUsage] { try await post("/api/usage/refresh") }

  public static func conversationPath(_ key: String, _ action: String) -> String {
    "/api/tickets/\(escape(key))/\(action)"
  }

  // oxlint-disable-next-line visor/comments -- older servers ignore the header
  // Asks for message pictures as paths the server serves rather than inline base64; a server
  // without it ignores the header and sends them inline.
  public func conversationStream(_ key: String) -> LiveStream {
    LiveStream(
      client: self, path: Self.conversationPath(key, "events"),
      headers: Contract.shared.imageRefs.headers.merging(Contract.shared.patchGrowth) { $1 })
  }

  public func startChat(_ chat: NewChat) async throws -> StartedChat {
    try await post("/api/chats", chat)
  }

  public func sendMessage(
    _ text: String, images: [ImageAttachment]? = nil, fileMentions: [FileMention]? = nil,
    readMentions: Bool = false, to key: String, inVm: Bool = false
  ) async throws {
    try await send(
      Self.conversationPath(key, "messages"),
      OutgoingMessage(
        content: text, images: images, fileMentions: fileMentions?.isEmpty == true ? nil : fileMentions,
        readMentions: readMentions ? true : nil), timeout: inVm ? Self.vmTimeout : nil)
  }

  public func earlierMessages(_ key: String, before: String) async throws -> EarlierMessages {
    try await get(
      Self.path(Self.conversationPath(key, "earlier"), ["before": before]), headers: Contract.shared.imageRefs.headers)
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

  public func changeCodeComment(_ id: String, _ action: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "code-comment"), ["action": action, "id": id])
  }

  public func markSeen(_ key: String, completion: String) async throws -> CompletionView {
    try await post("/api/conversations/seen", ["key": key, "completion": completion])
  }

  public func sendNow(_ id: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "send-now"), ["id": id])
  }

  public func withdraw(_ id: String, from key: String) async throws -> WithdrawnMessage {
    try await post(Self.conversationPath(key, "withdraw"), ["id": id])
  }

  public func compact(_ key: String, instructions: String) async throws {
    try await send(Self.conversationPath(key, "compact"), instructions.isEmpty ? [:] : ["instructions": instructions])
  }

  public func addTodo(_ subject: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "todos"), ["subject": subject])
  }

  public func runShell(
    _ command: String, shared: Bool = true, requestId: String = UUID().uuidString.lowercased(), in key: String
  ) async throws {
    nonisolated struct Input: Encodable {
      let command: String
      let shared: Bool
      let requestId: String
    }

    try await send(
      Self.conversationPath(key, "shell"),
      Input(command: command, shared: shared, requestId: requestId))
  }

  public func stopShell(_ requestId: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "shell/stop"), ["requestId": requestId])
  }

  public func agentTranscript(_ id: String, in key: String) async throws -> AgentTranscript {
    try await get(
      Self.conversationPath(key, "agents/\(Self.escape(id))"),
      headers: Contract.shared.imageRefs.headers)
  }

  public func messageAgent(_ id: String, _ text: String, in key: String) async throws {
    try await send(
      Self.conversationPath(key, "agents/\(Self.escape(id))/messages"), OutgoingMessage(content: text, images: nil))
  }

  public func agentDefinitions() async throws -> [AgentDefinition] { try await get("/api/agent-definitions") }

  public func agentDefinitions(in key: String) async throws -> [AgentDefinition] {
    try await get(Self.conversationPath(key, "agent-definitions"))
  }

  /// `stage` is the one the owner saw waiting; the server refuses when another waits by now.
  public func approve(_ key: String, stage: String) async throws {
    try await send(Self.conversationPath(key, "approve"), ["stage": stage])
  }

  public func startAgain(_ key: String) async throws {
    try await send(Self.conversationPath(key, "start-again"), timeout: Self.vmTimeout)
  }

  public func stop(_ key: String) async throws { try await send(Self.conversationPath(key, "stop")) }

  public func answerPermission(_ id: String, option: String?, in key: String) async throws {
    nonisolated struct Answer: Encodable {
      let id: String
      let optionId: String?
    }

    try await send(Self.conversationPath(key, "permission"), Answer(id: id, optionId: option))
  }

  public func dismissReplies(_ offer: String, in key: String) async throws {
    try await send(Self.conversationPath(key, "replies/dismiss"), ["offer": offer])
  }

  public func rename(_ key: String, to title: String) async throws {
    try await send(Self.conversationPath(key, "title"), ["title": title])
  }

  public func remove(_ key: String) async throws {
    try await send(Self.conversationPath(key, "remove"), timeout: Self.removalTimeout)
  }

  public func finish(_ key: String) async throws { try await send(Self.conversationPath(key, "finish")) }

  public func continueAsChat(_ key: String) async throws {
    try await send(Self.conversationPath(key, "continue-as-chat"))
  }

  public func move(_ key: String, toProject directory: String) async throws {
    try await send(Self.conversationPath(key, "move-to-project"), ["folder": directory])
  }

  public func link(_ key: String, _ change: ChatLinkChange) async throws {
    try await send(Self.conversationPath(key, "links"), change)
  }

  public func snooze(_ key: String, until: Date?) async throws {
    try await send(
      "/api/conversations/snooze",
      until.map { ["key": .string(key), "until": .string(ISO8601.string($0))] }
        ?? ["key": JSONValue.string(key), "seconds": .null])
  }

  public func pin(_ id: String, _ pinned: Bool) async throws {
    nonisolated struct Change: Encodable {
      let pin: Dashboard.Pin
      let pinned: Bool
    }

    try await send("/api/pins", Change(pin: Dashboard.Pin(id: id), pinned: pinned))
  }

  public func dismissNeed(_ dismissal: JSONValue) async throws {
    try await send("/api/needs/dismissals", ["add": JSONValue.array([dismissal])])
  }

  public func restoreNeed(_ key: String) async throws {
    try await send("/api/needs/dismissals", ["remove": [key]])
  }
}
