import Foundation

public struct WorkspaceDiff: Decodable, Sendable, Hashable {
  public let available: Bool
  public let scope: String
  public let reason: String?
  public let patch: String?
  public let branch: String?
  public let baseBranch: String?
  public let untracked: [String]?
  public let capturedAt: String?

  public static let branchScope = "branch"
}

extension VisorClient {
  public func workspaceDiff(_ key: String, scope: String) async throws -> WorkspaceDiff {
    try await get(Self.path(Self.conversationPath(key, "diff"), ["scope": scope]))
  }
}
