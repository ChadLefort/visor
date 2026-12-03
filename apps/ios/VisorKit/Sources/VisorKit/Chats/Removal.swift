import Foundation

public struct RemovableRuns: Decodable, Sendable, Hashable {
  public struct Run: Decodable, Sendable, Hashable, Identifiable {
    public let key: String
    public let title: String
    public let live: Bool
    public let instance: String?

    public var id: String { key }
    var name: String { instance.map { "\(title) (on \($0))" } ?? title }
  }

  public struct Choice: Sendable, Hashable {
    public let label: String
    public let description: String
    public let ticked: Bool
  }

  public let runs: [Run]

  public var choice: Choice {
    let count = runs.count
    let names = runs.map(\.name)
    let named = count > 2 ? names.prefix(2) + ["\(count - 2) more"] : names
    let list = ListFormatter()

    list.locale = Locale(identifier: "en_US")

    let listed = list.string(from: named) ?? names.joined(separator: ", ")
    let live = runs.count(where: \.live)
    let leaves =
      count == 1
      ? "\(listed) leaves its list as well. Its files, worktree and branch stay on disk."
      : "\(listed) leave their lists as well. Their files, worktrees and branches stay on disk."
    let stops =
      switch live {
      case 0: ""
      case 1: " 1 run is still working and stops."
      default: " \(live) runs are still working and stop."
      }

    return Choice(
      label: count == 1 ? "Remove its run too" : "Remove its \(count) runs too", description: leaves + stops,
      ticked: live == 0)
  }
}

public struct LocalTask: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let revision: Int
}

extension Dashboard {
  public func hasRuns(_ item: Ticket) -> Bool {
    item.runs?.isEmpty == false || conversations.contains { $0.runOf?.key == item.key && !$0.isArchived }
  }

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
