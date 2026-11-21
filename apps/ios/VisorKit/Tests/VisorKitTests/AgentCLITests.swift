import Foundation
import Testing

@testable import VisorKit

@Test func readsTheInstalledAgents() throws {
  let json =
    #"{"agents":[{"id":"pi","name":"Pi","command":"pi","mark":"pi"},{"id":"claude","name":"Claude Code","command":"claude","mark":"claude-code"}]}"#

  nonisolated struct Listed: Decodable { let agents: [AgentCLI] }

  let agents = try JSONDecoder().decode(Listed.self, from: Data(json.utf8)).agents

  #expect(agents.map(\.name) == ["Pi", "Claude Code"])
}

@Test func namesAPlaceWithoutAPathUnlessItsAProject() throws {
  let encode = { (place: AgentPlace) in
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(place)) as? [String: String]
  }

  #expect(try encode(.home) == ["kind": "home"])
  #expect(try encode(.here) == ["kind": "here"])
  #expect(try encode(.project("/work/visor")) == ["kind": "project", "path": "/work/visor"])
}
