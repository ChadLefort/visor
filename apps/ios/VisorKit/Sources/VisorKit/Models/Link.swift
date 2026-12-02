import Foundation

public struct LinkMember: Decodable, Sendable, Hashable, Identifiable {
  public let url: String
  public let name: String
  public let color: String?
  public let icon: String?

  public var id: String { url }

  public init(url: String, name: String, color: String? = nil, icon: String? = nil) {
    self.url = url
    self.name = name
    self.color = color
    self.icon = icon
  }
}

public struct LinkView: Decodable, Sendable, Hashable {
  public struct Sync: Decodable, Sendable, Hashable {
    public let todos: Bool
  }

  public let linked: Bool
  public let selfURL: String?
  public let members: [LinkMember]
  public let sync: Sync?

  enum CodingKeys: String, CodingKey {
    case linked, members, sync
    case selfURL = "self"
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    linked = try container.decode(Bool.self, forKey: .linked)
    selfURL = try container.decodeIfPresent(String.self, forKey: .selfURL)
    members = try container.decodeIfPresent([LinkMember].self, forKey: .members) ?? []
    sync = try container.decodeIfPresent(Sync.self, forKey: .sync)
  }

  public var others: [LinkMember] { members.filter { $0.url != selfURL } }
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
}

public struct RepositoryInstance: Decodable, Sendable, Hashable {
  public let url: String
  public let online: Bool
  public let repository: String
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

  public func repositoryInstances(_ project: String) async throws -> [RepositoryInstance] {
    nonisolated struct Answers: Decodable { let instances: [RepositoryInstance] }

    return try await get(Self.path("/api/link/repository", ["project": project]), as: Answers.self).instances
  }

  public func remoteChats(_ key: String) async throws -> [RemoteChat] {
    try await get(Self.conversationPath(key, "remote-chats"))
  }

  public func linkSignIn(to instance: LinkMember) async throws -> URL? {
    nonisolated struct Claim: Decodable { let url: String }

    return URL(string: try await post("/api/link/sign-in", ["url": instance.url, "next": "/"], as: Claim.self).url)
  }
}
