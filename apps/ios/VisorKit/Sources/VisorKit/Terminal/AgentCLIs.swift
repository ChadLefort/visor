import Foundation

/// An agent CLI installed on Visor's machine, from `GET /api/terminals/agents`, the owner's
/// favourite first. `mark` names its provider's mark, like `claude-code`.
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

  /// The provider mark of the agent CLI a program is, by its command, like `antigravity` for `agy`,
  /// whether or not it's installed here.
  public static func mark(of program: String?) -> String? {
    Contract.shared.terminal.agentMarks.first { $0.command == program }?.mark
  }

  public static func installed(_ client: VisorClient) async throws -> [AgentCLI] {
    nonisolated struct Listed: Decodable { let agents: [AgentCLI] }

    return try await client.get("/api/terminals/agents", as: Listed.self).agents
  }

  /// Starts a Visor shell running the agent, and gives the shell's id to open and its folder.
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

/// Where a new agent starts: home, one of the owner's projects, or where the terminal on screen works.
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
