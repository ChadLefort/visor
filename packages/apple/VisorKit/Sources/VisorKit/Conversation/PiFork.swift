import Foundation

public struct PiFork: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let messageCount: Int
  public let command: String
}

extension VisorClient {
  public func forkToPi(_ key: String) async throws -> PiFork {
    try await post(Self.conversationPath(key, "pi-fork"))
  }

  public func piForkSession(_ key: String, fork: String) async throws -> Data {
    try await download(Self.conversationPath(key, "pi-fork/\(Self.escape(fork))/session.jsonl"))
  }
}
