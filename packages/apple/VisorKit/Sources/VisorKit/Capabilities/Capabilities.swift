import Foundation

public struct Capabilities: Decodable, Sendable, Hashable {
  public static func summary(_ description: String) -> String {
    Contract.regex(Contract.shared.firstSentence).flatMap { description.prefixMatch(of: $0) }
      .map { String(description[$0.range]) } ?? description
  }

  public struct Tool: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let description: String
    public let required: Bool
    public let deferred: Bool
    public let tokens: Double

    public var id: String { name }
  }

  public struct Skill: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let description: String
    public let path: String
    public let manualOnly: Bool
    public let bundled: Bool
    public let tokens: Double

    public var id: String { name }
  }

  public let tools: [Tool]
  public let skills: [Skill]
  public let bundledSkills: [SkillCheck]?
  public let mcpServers: [McpServer]
}

public struct McpClient: Decodable, Sendable, Hashable, Identifiable {
  public enum Tier: String, Codable, Sendable, CaseIterable {
    case read, act, automation
  }

  public let id: String
  public let name: String
  public let tier: Tier
  public let createdAt: Double
  public let lastUsedAt: Double?

  public var created: Date { Date(timeIntervalSince1970: createdAt / 1000) }
  public var lastUsed: Date? { lastUsedAt.map { Date(timeIntervalSince1970: $0 / 1000) } }
}

public struct CreatedMcpClient: Decodable, Sendable, Hashable {
  public let client: McpClient
  public let token: String

  public func endpoint(on origin: URL) -> String { origin.appending(path: "api/mcp").absoluteString }
}

extension VisorClient {
  public func setSkill(_ name: String, slashOnly: Bool) async throws -> Capabilities {
    nonisolated struct Change: Encodable {
      let name: String
      let slashOnly: Bool
    }

    return try await post("/api/capabilities/skill-slash-only", Change(name: name, slashOnly: slashOnly))
  }

  public func mcpClients() async throws -> [McpClient] {
    nonisolated struct Answer: Decodable { let clients: [McpClient] }

    return try await get("/api/mcp-clients", as: Answer.self).clients
  }

  public func createMcpClient(_ name: String, tier: McpClient.Tier, password: String) async throws -> CreatedMcpClient {
    nonisolated struct New: Encodable {
      let name: String
      let tier: McpClient.Tier
      let password: String
    }

    return try await post("/api/mcp-clients", New(name: name, tier: tier, password: password))
  }

  public func revokeMcpClient(_ name: String) async throws {
    try await send("/api/mcp-clients/revoke", ["name": name])
  }
}
