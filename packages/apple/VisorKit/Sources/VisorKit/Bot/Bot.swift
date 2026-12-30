import Foundation

public struct MemoryFiles: Decodable, Sendable, Hashable {
  public let soul: String
  public let memory: String
  public let user: String
  public let limits: Limits?

  public struct Limits: Decodable, Sendable, Hashable {
    public let soul: Int
    public let memory: Int
    public let user: Int
  }

  public enum File: String, CaseIterable, Sendable, Identifiable {
    case soul, memory, user

    public var id: String { rawValue }
  }

  public func text(_ file: File) -> String {
    switch file {
    case .soul: soul
    case .memory: memory
    case .user: user
    }
  }

  public func limit(_ file: File) -> Int? {
    switch file {
    case .soul: limits?.soul
    case .memory: limits?.memory
    case .user: limits?.user
    }
  }
}

/// The heartbeat, from `GET /api/heartbeat`. Its settings stay JSON so a save sends back every field
/// the phone doesn't edit, like the model and the days, as it read them.
public struct Heartbeat: Decodable, Sendable, Hashable {
  public let settings: [String: JSONValue]
  public let revision: Int
  public let beats: [Beat]?
  public let status: String

  public struct Beat: Decodable, Sendable, Hashable {
    public let at: String
    public let when: String
    public let outcome: String
    public let noticed: [String]?
    public let chat: String?
    public let error: String?

    public var mark: BotMark.State { HeartbeatLimits.server.marks[outcome] ?? .unknown }
  }
}

public struct VoiceSetup: Decodable, Sendable, Hashable {
  public let setupCode: String
}

extension VisorClient {
  public func memory() async throws -> MemoryFiles { try await get("/api/memory") }

  public func save(_ file: MemoryFiles.File, _ text: String) async throws -> MemoryFiles {
    try await post("/api/memory", [file.rawValue: text])
  }

  public func heartbeat() async throws -> Heartbeat { try await get("/api/heartbeat") }

  public func saveHeartbeat(_ settings: [String: JSONValue]) async throws -> Heartbeat {
    try await post("/api/heartbeat", settings)
  }

  public func checkHeartbeat() async throws -> Heartbeat { try await post("/api/heartbeat/check") }

  public func makeVoiceKey() async throws -> String {
    try await post("/api/home-assistant/voice-key", as: VoiceSetup.self).setupCode
  }

  public func removeVoiceKey() async throws -> Connector.Settings {
    try await post("/api/home-assistant/voice-key/remove")
  }
}
