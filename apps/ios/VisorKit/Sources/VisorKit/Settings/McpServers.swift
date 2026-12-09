import Foundation

public struct McpServer: Decodable, Sendable, Hashable, Identifiable {
  public enum Status: String, OpenEnum, Sendable, CaseIterable {
    case connecting, connected, error, off, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let name: String
  public let description: String
  public let transport: String
  public let status: Status
  public let tools: Int
  public let error: String?

  public var id: String { name }

  public static var connectingPoll: Duration { .milliseconds(Contract.shared.mcpConnectingPollMs) }

  public var summary: String {
    let words = Contract.shared.mcpStatuses[status.rawValue] ?? ""

    guard status == .connected else { return words }

    return "\(words) · \(tools) \(tools == 1 ? "tool" : "tools")"
  }

  public static func disabled(_ current: [String], turning name: String, on: Bool) -> [String] {
    let others = current.filter { $0 != name }

    return on ? others : others + [name]
  }
}

extension VisorClient {
  public func mcpServers() async throws -> [McpServer] {
    nonisolated struct Capabilities: Decodable { let mcpServers: [McpServer] }

    return try await get("/api/capabilities", as: Capabilities.self).mcpServers
  }
}
