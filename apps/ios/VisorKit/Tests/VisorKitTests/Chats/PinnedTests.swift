import Foundation
import Testing

@testable import VisorKit

@Test func pinnedConversationsFollowThePinOrderAndSkipProjectsAndMissingOnes() throws {
  var json = try #require(JSONSerialization.jsonObject(with: fixture("dashboard.json")) as? [String: Any])

  json["pins"] = [
    ["kind": "item", "key": "TEST-433"],
    ["kind": "project", "path": "/home/development/test-chambers"],
    ["kind": "item", "key": "gone"],
    ["kind": "item", "key": "TEST-428"],
  ]

  let dashboard = try JSONDecoder().decode(Dashboard.self, from: JSONSerialization.data(withJSONObject: json))
  let shown = dashboard.conversations.filter { $0.key != "TEST-428" }

  #expect(dashboard.pinned(among: dashboard.conversations).map(\.key) == ["TEST-433", "TEST-428"])
  #expect(dashboard.pinned(among: shown).map(\.key) == ["TEST-433"])
  #expect(dashboard.pinned("TEST-428"))
  #expect(!dashboard.pinned("TEST-431"))
}
