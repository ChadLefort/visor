import Foundation

public struct LinkMember: Decodable, Sendable, Hashable, Identifiable {
  public let url: String
  public let name: String
  public let color: String?
  public let icon: String?

  public var id: String { url }

  public var place: String {
    if url == Contract.shared.vms.ownMachine { return WorkspaceRuntime.host.title }

    guard let address = URL(string: url) else { return url }

    let path = address.path(percentEncoded: false)

    return path.hasPrefix(Contract.shared.vms.filesIn) ? RunsIn.shown(path) : address.host() ?? url
  }

  public init(url: String, name: String, color: String? = nil, icon: String? = nil) {
    self.url = url
    self.name = name
    self.color = color
    self.icon = icon
  }
}

public struct LinkView: Decodable, Sendable, Hashable {
  public struct Sync: Decodable, Sendable, Hashable {
    public enum Key: String, Decodable, Sendable {
      case todos, calendar
    }

    public let todos: Bool
    public let calendar: Bool

    public subscript(_ key: Key) -> Bool {
      switch key {
      case .todos: todos
      case .calendar: calendar
      }
    }
  }

  public let linked: Bool
  public let selfURL: String?
  public let leaderURL: String?
  public let members: [LinkMember]
  public let vms: [LinkMember]
  let forVms: [String: [LinkMember]]
  public let sync: Sync?

  enum CodingKeys: String, CodingKey {
    case linked, members, vms, forVms, sync
    case selfURL = "self"
    case leaderURL = "master"
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    linked = try container.decode(Bool.self, forKey: .linked)
    selfURL = try container.decodeIfPresent(String.self, forKey: .selfURL)
    leaderURL = try container.decodeIfPresent(String.self, forKey: .leaderURL)
    members = try container.decodeIfPresent([LinkMember].self, forKey: .members) ?? []
    vms = try container.decodeIfPresent([LinkMember].self, forKey: .vms) ?? []
    forVms = try container.decodeIfPresent([String: [LinkMember]].self, forKey: .forVms) ?? [:]
    sync = try container.decodeIfPresent(Sync.self, forKey: .sync)
  }

  public var others: [LinkMember] { others(besides: selfURL) }

  public func others(besides shown: String?) -> [LinkMember] { members.filter { $0.url != (shown ?? selfURL) } }

  public func shown(viewing: LinkMember?) -> LinkMember? {
    guard !others.isEmpty else { return nil }

    return members.first { $0.url == (viewing?.url ?? selfURL) } ?? viewing
  }
}

public struct LinkedItem: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let summary: String
  public let status: TicketStatus
  public let kind: String?
  public let question: String?
  public let unseenCompletion: Bool?
  public let remoteWaiting: RemoteWaiting?
  public let snoozedUntil: String?
  public let activity: LinkedActivity?
  public let updatedAt: String

  public var id: String { key }
  public var isChat: Bool { kind == "chat" }
  public var shownKey: String? { JiraKey.matches(key) ? key : nil }
}

public struct RemoteChat: Decodable, Sendable, Hashable {
  public struct Instance: Decodable, Sendable, Hashable {
    public let url: String
    public let name: String
  }

  public let instance: Instance
  public let key: String
  public let summary: String
  public let number: Int
}

public struct LinkedNow: Decodable, Sendable, Hashable, Identifiable {
  public let instance: LinkMember
  public let items: [LinkedItem]
  public let error: String?

  public var id: String { instance.url }
}

extension VisorClient {
  public func link() async throws -> LinkView { try await get("/api/link") }

  public func linkedNow() async throws -> [LinkedNow] { try await get("/api/link/now") }

  public func inviteToLink(origin: String) async throws -> String {
    nonisolated struct Invite: Decodable { let code: String }

    return try await post("/api/link/invite", ["origin": origin], as: Invite.self).code
  }

  public func joinLink(code: String, origin: String) async throws {
    try await send("/api/link/join", ["code": code, "origin": origin])
  }

  public func leadLink(_ member: LinkMember) async throws { try await send("/api/link/master", ["url": member.url]) }

  public func removeFromLink(_ member: LinkMember) async throws {
    try await send("/api/link/remove", ["url": member.url])
  }

  public func syncLink(_ key: LinkView.Sync.Key, _ on: Bool) async throws {
    try await send("/api/link/sync", [key.rawValue: on])
  }

  public func remoteChats(_ key: String) async throws -> [RemoteChat] {
    try await get(Self.conversationPath(key, "remote-chats"))
  }

  public func linkSignIn(to instance: LinkMember) async throws -> URL? {
    nonisolated struct Claim: Decodable { let url: String }

    return URL(string: try await post("/api/link/sign-in", ["url": instance.url, "next": "/"], as: Claim.self).url)
  }
}
