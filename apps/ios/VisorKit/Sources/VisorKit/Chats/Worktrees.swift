import Foundation

public struct Worktree: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let branch: String
  public let ticket: String?
  public let usedAt: String?

  public var id: String { path }

  public var used: Date? { usedAt.flatMap(ISO8601.date) }
}

public enum NewChatPlace: Hashable, Sendable {
  case directory
  case newWorktree
  case existing(Worktree)

  public var mode: WorkspaceMode { self == .directory ? .folder : .worktree }

  public var worktree: String? {
    if case .existing(let worktree) = self { worktree.path } else { nil }
  }
}

extension VisorClient {
  public func worktrees(of project: String) async throws -> [Worktree] {
    try await get(Self.path("/api/repositories/worktrees", ["path": project]), as: [Worktree].self)
  }
}
