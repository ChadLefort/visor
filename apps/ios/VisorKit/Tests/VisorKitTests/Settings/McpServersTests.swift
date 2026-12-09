import Foundation
import Testing

@testable import VisorKit

private struct Capabilities: Decodable { let mcpServers: [McpServer] }

private func demoServers() throws -> [McpServer] {
  try fixture("mcp-servers.json", as: Capabilities.self).mcpServers
}

private func server(_ status: String, tools: Int = 0) throws -> McpServer {
  try JSONDecoder().decode(
    McpServer.self,
    from: Data(#"{"name":"docs","description":"","transport":"stdio","status":"\#(status)","tools":\#(tools)}"#.utf8))
}

@Test func readsTheDemosBrokenServerAndItsWorkingOne() throws {
  let servers = try demoServers()
  let broken = try #require(servers.first { $0.name == "turret-control" })
  let working = try #require(servers.first { $0.name == "chamber-docs" })

  #expect(broken.status == .error)
  #expect(broken.error?.isEmpty == false)
  #expect(working.status == .connected)
  #expect(working.tools > 0)
}

@Test func keepsAStatusItDoesNotKnow() throws {
  #expect(try server("sleeping").status == .unknown)
}

@Test func turningAServerOffListsItOnceAndOnTakesItOut() {
  #expect(McpServer.disabled(["docs"], turning: "turrets", on: false) == ["docs", "turrets"])
  #expect(McpServer.disabled(["docs", "turrets"], turning: "turrets", on: false) == ["docs", "turrets"])
  #expect(McpServer.disabled(["docs", "turrets"], turning: "turrets", on: true) == ["docs"])
  #expect(McpServer.disabled(["docs"], turning: "turrets", on: true) == ["docs"])
}

@Test func saysTheStatusInTheServersWords() throws {
  let words = Contract.shared.mcpStatuses
  let connected = try #require(words["connected"])

  #expect(try server("connected", tools: 1).summary == "\(connected) · 1 tool")
  #expect(try server("connected", tools: 3).summary == "\(connected) · 3 tools")
  #expect(try server("error").summary == words["error"])
  #expect(try server("off").summary == words["off"])
}
