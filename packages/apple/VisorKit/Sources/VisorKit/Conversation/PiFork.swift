import Foundation

public struct PiFork: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let ticketKey: String
  public let checkpointId: String
  public let messageCount: Int
  public let bytes: Int
}

public enum PiForkResult: Decodable, Sendable, Hashable {
  case made(PiFork)
  case stale(requestId: String, checkpointId: String)

  private enum Keys: String, CodingKey { case kind, requestId, checkpointId }

  public init(from decoder: any Decoder) throws {
    let keys = try decoder.container(keyedBy: Keys.self)

    guard keys.contains(.kind) else {
      self = .made(try PiFork(from: decoder))

      return
    }

    self = .stale(
      requestId: try keys.decode(String.self, forKey: .requestId),
      checkpointId: try keys.decode(String.self, forKey: .checkpointId))
  }
}

public struct PiForkCommand: Decodable, Sendable, Hashable {
  public let forkId: String
  public let cwd: String
  public let command: String
}

extension VisorClient {
  public func piForkCheckpoint(_ key: String) async throws -> String {
    nonisolated struct Preparation: Decodable { let checkpointId: String }

    return try await get(Self.conversationPath(key, "pi-fork"), as: Preparation.self).checkpointId
  }

  public func forkToPi(_ key: String, request: String, checkpoint: String) async throws -> PiForkResult {
    try await post(Self.conversationPath(key, "pi-fork"), ["requestId": request, "checkpointId": checkpoint])
  }

  public func piForkCommand(_ key: String, fork: String) async throws -> PiForkCommand {
    try await get(Self.conversationPath(key, "pi-fork/\(Self.escape(fork))/command"))
  }

  public func piForkSession(_ key: String, fork: String) async throws -> Data {
    try await download(Self.conversationPath(key, "pi-fork/\(Self.escape(fork))/session.jsonl"))
  }
}
