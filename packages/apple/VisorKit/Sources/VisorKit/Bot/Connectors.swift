import Foundation

public enum Connector: String, CaseIterable, Decodable, Sendable, Identifiable {
  case beszel, discord, google
  case homeAssistant = "home-assistant"
  case homepage, immich, vault

  public struct Group: Decodable, Sendable, Identifiable {
    public let title: String
    public let connectors: [Connector]

    public var id: String { title }
  }

  public static var bot: [Group] { Contract.shared.bot.connectors }
  public static var homeLab: [Connector] { Contract.shared.bot.homeLab }

  public var id: String { rawValue }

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

    private init(status: Status?, connection: Connection, facts: [String], values: [String: JSONValue]) {
      self.status = status
      self.connection = connection
      self.facts = facts
      self.values = values
    }

    public init(from decoder: Decoder) throws {
      let fields = try decoder.container(keyedBy: Keys.self)

      status = try fields.decodeIfPresent(Status.self, forKey: .status)
      connection = try fields.decode(Connection.self, forKey: .connection)
      facts = try fields.decodeIfPresent([String].self, forKey: .facts) ?? []
      values = try [String: JSONValue](from: decoder)
    }

    func changing(_ update: [String: JSONValue]) -> Settings {
      Settings(
        status: status, connection: connection, facts: facts, values: values.merging(update) { _, next in next })
    }

    public var problem: String? { connection.state == .error ? status?.error ?? connection.text : nil }

    // oxlint-disable-next-line visor/comments -- the server leaves a service's login empty when it needs one
    /// Nothing works until its login is typed in, for the first time or again.
    public var needsLogin: Bool { connection.state == .off || connection.state == .error }
  }

  public struct State: Sendable, Hashable {
    public let text: String
    public let fact: String?
    public let problem: String?
  }

  public func line(_ settings: Settings) -> String {
    let known = [settings.connection.account].compactMap { $0 } + settings.facts

    return settings.connection.state == .on && !known.isEmpty ? known.joined(separator: " · ") : pitch
  }

  public static func state(_ settings: Settings) -> State {
    State(
      text: settings.connection.text, fact: settings.facts.isEmpty ? nil : settings.facts.joined(separator: " · "),
      problem: settings.status?.error)
  }
}

public struct Connection: Decodable, Sendable, Hashable {
  public enum State: String, OpenEnum, Sendable, Hashable, CaseIterable {
    case on, connecting, off, error, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let state: State
  public let text: String
  public let account: String?
}

extension VisorClient {
  public func settings(of connector: Connector) async throws -> Connector.Settings {
    try await get("/api/\(connector.rawValue)")
  }

  public func save(_ connector: Connector, _ update: [String: JSONValue]) async throws -> Connector.Settings {
    try await post("/api/\(connector.rawValue)", update)
  }
}
