import Foundation

public struct RemovableRuns: Decodable, Sendable, Hashable {
  public struct Run: Decodable, Sendable, Hashable, Identifiable {
    public let key: String

    public var id: String { key }
  }

  public struct Choice: Decodable, Sendable, Hashable {
    public let label: String
    public let description: String
    public let off: String
    public let ticked: Bool
  }

  public let runs: [Run]
  public let choice: Choice?
}

public struct LocalTask: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let revision: Int
}

extension Ticket {
  public func removeTakesRuns(among conversations: [Ticket]) -> Bool {
    runs?.isEmpty == false || conversations.contains { $0.runOf?.key == key && !$0.isArchived }
  }
}

extension Dashboard {
  public func localTask(_ key: String) -> LocalTask? { localTasks?.first { $0.id == key } }
}

extension VisorClient {
  public func removableRuns(_ key: String) async throws -> RemovableRuns {
    try await get(Self.conversationPath(key, "remove"))
  }

  public func remove(_ key: String, runs: Bool, seen: [String]) async throws -> [String] {
    nonisolated struct Removal: Encodable {
      let runs: Bool
      let seen: [String]
    }

    nonisolated struct Removed: Decodable { let stayed: [String] }

    return try await post(Self.conversationPath(key, "remove"), Removal(runs: runs, seen: seen), as: Removed.self)
      .stayed
  }

  public func deleteLocalTask(_ id: String, revision: Int) async throws {
    try await send("/api/local-tasks/\(Self.escape(id))/delete", ["revision": revision])
  }
}
