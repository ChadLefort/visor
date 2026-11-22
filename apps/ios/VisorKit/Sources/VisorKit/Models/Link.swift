import Foundation

/// One Visor in the owner's linked group, as `/api/link` and `/api/link/now` name it.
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

/// This instance's place in its linked group, from `GET /api/link`.
public struct LinkView: Decodable, Sendable, Hashable {
  public let linked: Bool
  public let selfURL: String?
  public let members: [LinkMember]

  enum CodingKeys: String, CodingKey {
    case linked, members
    case selfURL = "self"
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    linked = try container.decode(Bool.self, forKey: .linked)
    selfURL = try container.decodeIfPresent(String.self, forKey: .selfURL)
    members = try container.decodeIfPresent([LinkMember].self, forKey: .members) ?? []
  }

  /// The other instances, this one left out.
  public var others: [LinkMember] { members.filter { $0.url != selfURL } }
}

/// A ticket or chat a linked instance has that needs the owner or is working.
public struct LinkedItem: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let summary: String
  public let status: TicketStatus
  public let kind: String?
  public let question: String?
  public let unseenCompletion: Bool?
  public let remoteWaiting: RemoteWaiting?
  public let snoozedUntil: String?
  public let updatedAt: String

  public var id: String { key }
  public var isChat: Bool { kind == "chat" }
}

/// What one linked instance has on now, or why it couldn't say, from `GET /api/link/now`.
public struct LinkedNow: Decodable, Sendable, Hashable, Identifiable {
  public let instance: LinkMember
  public let items: [LinkedItem]
  public let error: String?

  public var id: String { instance.url }
}

extension VisorClient {
  public func link() async throws -> LinkView { try await get("/api/link") }

  public func linkedNow() async throws -> [LinkedNow] { try await get("/api/link/now") }

  /// A one-time sign-in link to a linked instance, which that instance redeems for a session there.
  public func linkSignIn(to instance: LinkMember) async throws -> URL? {
    nonisolated struct Claim: Decodable { let url: String }

    return URL(string: try await post("/api/link/sign-in", ["url": instance.url, "next": "/"], as: Claim.self).url)
  }
}
