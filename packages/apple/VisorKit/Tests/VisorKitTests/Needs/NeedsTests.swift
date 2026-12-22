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

@Test func namesThePullRequestsANeedSpeaksFor() throws {
  let needs = try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))
  let handoff = try #require(needs.rows.first { $0.id == "jira:TEST-412:ready-for-qa" })

  #expect(handoff.pulls == ["aperture/test-chambers#124"])
  #expect(needs.rows.first { $0.kind == "approval" }?.pulls == [])
}

@Test func aNeedSaysItsReasonUnderItsTitleAsTheWebDoes() throws {
  let needs = try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))
  let handoff = try #require(needs.rows.first { $0.id == "jira:TEST-412:ready-for-qa" })
  let approval = try #require(needs.rows.first { $0.kind == "approval" })

  #expect(handoff.needAction == "Move to In QA")
  #expect(handoff.needLine == "TEST-412 · Code Review · test-chambers#124 approved")
  #expect(approval.needLine == approval.subtitle)

  let due = try #require(needs.rows.first { $0.need == .todo && $0.needAction == "Overdue" })

  #expect(due.needLine == "Todo due Nov 19, 4:00 PM")

  let event = try #require(needs.rows.first { $0.need == .event })

  #expect(event.needLine == "Releases · until 9:18 PM")
}

@Test func readsNeedsYouFromItsStream() throws {
  var parser = ServerSentEventParser()
  let events = parser.feed(try fixture("needs.sse"))
  let streamed = try #require(try events.compactMap { try Needs($0) }.first)

  #expect(streamed == (try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))))
  #expect(try Needs(ServerSentEvent(event: "dashboard", data: "{}")) == nil)
  #expect(throws: DecodingError.self) { try Needs(ServerSentEvent(event: "needs", data: #"{"rows":[{}]}"#)) }
}
