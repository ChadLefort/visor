import Foundation

public enum Connector: String, CaseIterable, Sendable, Identifiable {
  case google, immich, vault

  public var id: String { rawValue }

  public var name: String {
    switch self {
    case .google: "Google"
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
  public let text: String
}

extension VisorClient {
  public func settings(of connector: Connector) async throws -> Connector.Settings {
    try await get("/api/\(connector.rawValue)")
  }
}
