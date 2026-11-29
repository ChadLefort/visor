import Foundation

public struct AgentCLI: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let command: String
  public let mark: String

  public init(id: String, name: String, command: String, mark: String) {
    self.id = id
    self.name = name
    self.command = command
    self.mark = mark
  }

  public static func mark(of program: String?) -> String? {
    Contract.shared.terminal.agentMarks.first { $0.command == program }?.mark
  }

  public static func installed(_ client: VisorClient) async throws -> [AgentCLI] {
    nonisolated struct Listed: Decodable { let agents: [AgentCLI] }

    return try await client.get("/api/terminals/agents", as: Listed.self).agents
  }

  /// `from` is the shell whose folder `.here` means.
  public func start(
    _ client: VisorClient, in place: AgentPlace, from: String? = nil
  ) async throws -> (
    id: String, folder: String
  ) {
    nonisolated struct Request: Encodable {
      let agent: String
      let place: AgentPlace
      let from: String?
    }
    nonisolated struct Started: Decodable {
      let id: String
      let folder: String
    }

    let started: Started = try await client.post(
      "/api/terminals/agents", Request(agent: id, place: place, from: from))

    return (started.id, started.folder)
  }
}

public enum AgentPlace: Encodable, Sendable, Hashable {
  case home
  case project(String)
  case here

  private enum CodingKeys: String, CodingKey { case kind, path }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .home: try container.encode("home", forKey: .kind)
    case .here: try container.encode("here", forKey: .kind)
    case .project(let path):
      try container.encode("project", forKey: .kind)
      try container.encode(path, forKey: .path)
    }
  }
}
