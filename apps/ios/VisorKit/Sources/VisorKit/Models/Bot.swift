import Foundation

/// The persona and the bot's two memory files, from `GET /api/memory`.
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
  public let nextAt: String?
  /// Newest first.
  public let beats: [Beat]?

  public struct Beat: Decodable, Sendable, Hashable {
    public let at: String
    /// `sent`, `quiet`, `nothing`, `held`, `failed` or `skipped`.
    public let outcome: String
    public let noticed: [String]?
    public let chat: String?
    public let error: String?
  }
}

/// Home Assistant as Connectors shows it, from `GET /api/home-assistant`: whether a token or voice
/// key is saved, never either.
public struct HomeAssistant: Decodable, Sendable, Hashable {
  public let url: String?
  public let tokenSet: Bool
  public let voiceKeySet: Bool
  public let status: Status?
  /// Where Home Assistant reaches Visor, which needs LAN sharing on.
  public let address: String?

  public struct Status: Decodable, Sendable, Hashable {
    public let connected: Bool
    public let location: String?
    public let version: String?
    public let error: String?
  }
}

/// What `POST /api/home-assistant/voice-key` gives once: everything Home Assistant needs to reach Visor.
public struct VoiceSetup: Decodable, Sendable, Hashable {
  public let setupCode: String
}

/// What `POST /api/home-assistant` takes from the phone: the address, and a token only when replacing it.
public struct HomeAssistantUpdate: Encodable, Sendable {
  public let url: String
  public let token: String?

  public init(url: String, token: String?) {
    self.url = url
    self.token = token
  }
}

extension VisorClient {
  public func memory() async throws -> MemoryFiles { try await get("/api/memory") }

  /// Saves one file on its own, so the others keep what Visor wrote since.
  public func save(_ file: MemoryFiles.File, _ text: String) async throws -> MemoryFiles {
    try await post("/api/memory", [file.rawValue: text])
  }

  public func heartbeat() async throws -> Heartbeat { try await get("/api/heartbeat") }

  public func saveHeartbeat(_ settings: [String: JSONValue]) async throws -> Heartbeat {
    try await post("/api/heartbeat", settings)
  }

  public func checkHeartbeat() async throws -> Heartbeat { try await post("/api/heartbeat/check") }

  public func homeAssistant() async throws -> HomeAssistant { try await get("/api/home-assistant") }

  public func save(_ update: HomeAssistantUpdate) async throws -> HomeAssistant {
    try await post("/api/home-assistant", update)
  }

  /// Makes a new voice key and answers its setup code, which Visor gives only this once.
  public func makeVoiceKey() async throws -> String {
    try await post("/api/home-assistant/voice-key", as: VoiceSetup.self).setupCode
  }

  public func removeVoiceKey() async throws -> HomeAssistant { try await post("/api/home-assistant/voice-key/remove") }
}
