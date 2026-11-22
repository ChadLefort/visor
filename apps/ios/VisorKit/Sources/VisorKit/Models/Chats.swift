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

public struct ArchiveRequest: Encodable, Sendable {
  let key: String
  let archived: Bool

  public init(key: String, archived: Bool) {
    self.key = key
    self.archived = archived
  }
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
  public func startChat(_ chat: NewChat) async throws -> StartedChat {
    try await post("/api/chats", chat)
  }
}
