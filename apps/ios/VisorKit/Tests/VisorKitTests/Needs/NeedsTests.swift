import Foundation
import Testing

@testable import VisorKit

@Test func decodesTheDemoNeeds() throws {
  let needs = try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))

  #expect(!needs.rows.isEmpty)
  #expect(needs.rows.contains { $0.kind == "approval" && $0.primary?.id == "approve" })
  #expect(needs.rows.allSatisfy { !$0.detail.contains("<harness>") })

  let ids = [NeedRow.Action.approve, NeedRow.Action.snooze, NeedRow.Action.done, NeedRow.Action.dismiss]

  #expect(needs.rows.flatMap(\.actions).allSatisfy { ids.contains($0.id) || $0.isReply })
}

@Test func readsNeedsYouFromItsStream() throws {
  var parser = ServerSentEventParser()
  let events = parser.feed(try fixture("needs.sse"))
  let streamed = try #require(try events.compactMap { try Needs($0) }.first)

  #expect(streamed == (try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))))
  #expect(try Needs(ServerSentEvent(event: "dashboard", data: "{}")) == nil)
  #expect(throws: DecodingError.self) { try Needs(ServerSentEvent(event: "needs", data: #"{"rows":[{}]}"#)) }
}
