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
      public let connected: Bool
      public let account: String?
      public let scopes: [String]?
      public let albums: Int?
      public let logins: Int?
      public let error: String?
    }

    public let keySet: Bool?
    public let clientId: String?
    public let secretSet: Bool?
    public let passwordSet: Bool?
    public let status: Status?
  }

  public struct State: Sendable, Hashable {
    public let text: String
    public let fact: String?
    public let problem: String?
  }

  public func state(_ settings: Settings) -> State {
    let fact = fact(settings.status)
    let problem = settings.status?.error

    guard set(settings), let status = settings.status else {
      return State(text: "Not set up", fact: fact, problem: problem)
    }

    guard status.connected else { return State(text: failure, fact: fact, problem: problem) }

    let text = self == .immich ? "Connected" : "Signed in as \(status.account ?? "the agent")"

    return State(text: text, fact: fact, problem: problem)
  }

  private func set(_ settings: Settings) -> Bool {
    switch self {
    case .google: true
    case .immich: settings.keySet == true
    case .vault: settings.clientId != nil && settings.secretSet == true && settings.passwordSet == true
    }
  }

  private var failure: String {
    switch self {
    case .google: "Can't sign in"
    case .immich: "Can't reach it"
    case .vault: "Can't unlock it"
    }
  }

  private func fact(_ status: Settings.Status?) -> String? {
    switch self {
    case .google:
      let services = (status?.scopes ?? []).compactMap { $0.split(separator: ".").first.map(String.init) }
      var seen = Set<String>()
      let unique = services.filter { seen.insert($0).inserted }

      return unique.isEmpty ? nil : unique.joined(separator: ", ")
    case .immich: return status?.albums.map { $0 == 1 ? "1 album" : "\($0) albums" }
    case .vault: return status?.logins.map { $0 == 1 ? "1 login" : "\($0) logins" }
    }
  }
}

extension VisorClient {
  public func settings(of connector: Connector) async throws -> Connector.Settings {
    try await get("/api/\(connector.rawValue)")
  }
}
