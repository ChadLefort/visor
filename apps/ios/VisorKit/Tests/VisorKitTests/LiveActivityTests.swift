import Foundation
import Testing

@testable import VisorKit

/// A demo ticket from `bun run dev:demo`, changed as a test needs.
private func ticket(_ changes: [String: Any]) throws -> Ticket {
  let url = try #require(Bundle.module.url(forResource: "Fixtures/dashboard.json", withExtension: nil))
  let dashboard = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  var first = try #require((dashboard["tickets"] as? [[String: Any]])?.first)

  first.merge(changes) { _, new in new }

  return try JSONDecoder().decode(Ticket.self, from: JSONSerialization.data(withJSONObject: first))
}

@Test func anActivitysStatusIsTheServers() throws {
  #expect(ActivityStatus(try ticket(["status": "running"])) == .running)
  #expect(ActivityStatus(try ticket(["status": "approval"])) == .approval)
  #expect(ActivityStatus(try ticket(["status": "blocked"])) == .blocked)
  #expect(ActivityStatus(try ticket(["status": "waiting", "question": "Which branch?"])) == .question)
  #expect(ActivityStatus(try ticket(["status": "completed", "question": NSNull()])) == .done)
}

@Test func aPushedStatusFromANewerServerStillDecodes() throws {
  let decoded = try JSONDecoder().decode([ActivityStatus].self, from: Data(#"["question","paused"]"#.utf8))

  #expect(decoded == [.question, .other("paused")])
  #expect(decoded.map(\.rawValue) == ["question", "paused"])
}

@Test func anActivitysDetailFitsWhatActivityKitTakes() throws {
  let long = String(repeating: "a", count: 500)
  let detail = try ticket(["status": "blocked", "blocker": long]).activityDetail

  #expect(detail.count == 300)
  #expect(detail.hasSuffix("…"))
  #expect(try ticket(["status": "waiting", "question": "Which branch?"]).activityDetail == "Which branch?")
}
