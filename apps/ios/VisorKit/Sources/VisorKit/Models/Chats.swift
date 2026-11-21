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

/// A Jira ticket or pull request to link, as `ItemLinksSchema` takes them.
public struct ItemLinks: Encodable, Sendable, Hashable {
  struct Ticket: Encodable, Sendable, Hashable { let key: String }

  var linkedTicket: Ticket?
  var pullRequest: String?

  /// Reads a typed Jira key, like TEST-428, or a GitHub pull request's address.
  public init?(_ text: String) {
    let typed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if JiraKey.matches(typed) {
      linkedTicket = Ticket(key: typed)
    } else if typed.contains(/^https:\/\/github\.com\/[^\/]+\/[^\/]+\/pull\/\d+/) {
      pullRequest = typed
    } else {
      return nil
    }
  }

  public var label: String {
    linkedTicket?.key ?? pullRequest.map { "PR #" + ($0.split(separator: "/").last ?? "") } ?? ""
  }
}

/// A chat to start, as `POST /api/chats` takes one.
public struct NewChat: Encodable, Sendable {
  public var content: String
  public var links: ItemLinks?
  public var images: [ImageAttachment]?
  public var folder: String?
  public var mode = "folder"
  public var agent: AgentSettings?
  public var context: String?

  public init(
    content: String, links: ItemLinks? = nil, images: [ImageAttachment]? = nil, folder: String? = nil,
    agent: AgentSettings? = nil, context: String? = nil
  ) {
    self.content = content
    self.links = links
    self.images = images
    self.folder = folder
    self.agent = agent
    self.context = context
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
