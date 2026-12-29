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

public enum RemovalWords {
  struct Words: Decodable, Sendable {
    struct Count: Decodable, Sendable {
      let note: String
      let stays: String
      let vmGoes: String
      let runs: String
      let tasks: String
    }

    let one: Count
    let several: Count
    let jira: String
    let kept: String
    let titleLimit: Int
  }

  public static func title(_ item: Ticket) -> String { item.isChat ? "Remove this chat?" : "Remove this conversation?" }

  public static func title(_ items: [Ticket], runs: Bool) -> String {
    if let only = items.first, items.count == 1 {
      return runs ? "Remove this \(only.isChat ? "chat" : "conversation") and its runs?" : title(only)
    }

    let noun = items.allSatisfy(\.isChat) ? "chats" : "conversations"

    return "Remove \(items.count) \(noun)\(runs ? " and their runs" : "")?"
  }

  public static func outcome(_ items: [Ticket], runs: Bool = false, kept: Bool = false, tasks: Bool = false) -> String {
    let words = Contract.shared.removal
    let count = items.count == 1 ? words.one : words.several
    let note = items.count == 1 ? count.note.replacing("{name}", with: items.first.map(name) ?? "") : count.note
    let stays = items.contains { $0.worksInVm && $0.workspaceMode == "worktree" } ? count.vmGoes : count.stays
    let jira = items.contains { $0.source == "jira" } ? words.jira : ""

    return
      (["\(note) \(stays)\(jira)."] + (runs ? [count.runs] : []) + (kept ? [words.kept] : [])
      + (tasks ? [count.tasks] : [])).joined(separator: " ")
  }

  private static func name(_ item: Ticket) -> String {
    if !item.isChat, JiraKey.matches(item.key) { return item.key }

    let limit = Contract.shared.removal.titleLimit

    guard !item.isChat, item.summary.utf16.count > limit else { return "“\(item.summary)”" }

    return "“\(item.summary.prefix(limit - 1).trimmingCharacters(in: .whitespaces))…”"
  }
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

    return try await post(
      Self.conversationPath(key, "remove"), Removal(runs: runs, seen: seen), as: Removed.self,
      timeout: Self.removalTimeout
    ).stayed
  }

  public func deleteLocalTask(_ id: String, revision: Int) async throws {
    try await send("/api/local-tasks/\(Self.escape(id))/delete", ["revision": revision])
  }
}
