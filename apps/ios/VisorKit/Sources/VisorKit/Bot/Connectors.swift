import Foundation

public enum Connector: String, CaseIterable, Sendable, Identifiable {
  case beszel, discord, google
  case homeAssistant = "home-assistant"
  case immich, vault

  public var id: String { rawValue }

  public var name: String {
    switch self {
    case .beszel: "Beszel"
    case .discord: "Discord"
    case .google: "Google"
    case .homeAssistant: "Home Assistant"
    case .immich: "Immich"
    case .vault: "Vaultwarden"
    }
  }

  public struct Settings: Decodable, Sendable, Hashable {
    public struct Status: Decodable, Sendable, Hashable {
      public let error: String?
    }

    public let status: Status?
    public let connection: Connection
    public let facts: [String]
    public let values: [String: JSONValue]

    private enum Keys: CodingKey {
      case status, connection, facts
    }

    public init(from decoder: Decoder) throws {
      let fields = try decoder.container(keyedBy: Keys.self)

      status = try fields.decodeIfPresent(Status.self, forKey: .status)
      connection = try fields.decode(Connection.self, forKey: .connection)
      facts = try fields.decodeIfPresent([String].self, forKey: .facts) ?? []
      values = try [String: JSONValue](from: decoder)
    }
  }

  public struct State: Sendable, Hashable {
    public let text: String
    public let fact: String?
    public let problem: String?
  }

  public static func state(_ settings: Settings) -> State {
    State(
      text: settings.connection.text, fact: settings.facts.isEmpty ? nil : settings.facts.joined(separator: " · "),
      problem: settings.status?.error)
  }
}

public struct Connection: Decodable, Sendable, Hashable {
  public enum State: String, OpenEnum, Sendable, Hashable, CaseIterable {
    case on, off, error, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let state: State
  public let text: String

  public init(state: State, text: String) {
    self.state = state
    self.text = text
  }
}

extension VisorClient {
  public func settings(of connector: Connector) async throws -> Connector.Settings {
    try await get("/api/\(connector.rawValue)")
  }

  public func save(_ connector: Connector, _ update: [String: JSONValue]) async throws -> Connector.Settings {
    try await post("/api/\(connector.rawValue)", update)
  }
}
