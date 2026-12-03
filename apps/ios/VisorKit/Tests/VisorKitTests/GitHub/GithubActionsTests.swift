import Foundation
import Testing

@testable import VisorKit

private func merge(_ status: String, bypass: Bool = false, methods: String = #"["MERGE"]"#) throws -> GithubMerge {
  try JSONDecoder().decode(
    GithubMerge.self,
    from: Data(
      #"{"methods":\#(methods),"preferred":"SQUASH","status":"\#(status)","bypass":\#(bypass),"head":"abc"}"#.utf8))
}

private func stack(_ parts: [(number: Int, state: String, draft: Bool, status: String)]) throws -> GithubStack {
  let pulls = parts.enumerated().map { index, part in
    #"{"number":\#(part.number),"title":"Part","branch":"b\#(index)","state":"\#(part.state)","draft":\#(part.draft),"position":\#(index + 1),"status":"\#(part.status)","stage":"review","statusLabel":"Open"}"#
  }

  return try JSONDecoder().decode(
    GithubStack.self, from: Data(#"{"number":7,"base":"main","pulls":[\#(pulls.joined(separator: ","))]}"#.utf8))
}

@Test func mergesAStackFromTheBottomUpToThisPart() throws {
  let parts = try stack([
    (1, "merged", false, "clean"), (2, "open", false, "clean"), (3, "open", false, "clean"),
    (4, "open", false, "clean"),
  ])

  #expect(GithubMerge.parts(of: 3, in: parts).map(\.number) == [2, 3])
  #expect(GithubMerge.parts(of: 9, in: parts).isEmpty)
  #expect(GithubMerge.parts(of: 3, in: nil).isEmpty)
}

@Test func letsAnAdminSkipOnlyRequirements() throws {
  let blocked = try merge("blocked", bypass: true).readiness(number: 1, draft: false, base: "main", parts: [])

  #expect(blocked.reason != nil)
  #expect(blocked.skippable)
  #expect(!blocked.allows(bypass: false))
  #expect(blocked.allows(bypass: true))

  let conflicting = try merge("conflicting", bypass: true).readiness(number: 1, draft: false, base: "main", parts: [])

  #expect(!conflicting.allows(bypass: true))
  #expect(try !merge("blocked").readiness(number: 1, draft: false, base: "main", parts: []).skippable)
  #expect(try merge("clean").readiness(number: 1, draft: false, base: "main", parts: []).allows(bypass: false))
}

@Test func aStackWaitsOnThePartsBelow() throws {
  let draftBelow = try stack([(1, "open", true, "draft"), (2, "open", false, "clean")])
  let blockedBelow = try stack([(1, "open", false, "blocked"), (2, "open", false, "clean")])
  let clean = try merge("clean", bypass: true)

  let held = clean.readiness(number: 2, draft: false, base: "main", parts: GithubMerge.parts(of: 2, in: draftBelow))

  #expect(held.reason?.contains("#1") == true)
  #expect(!held.allows(bypass: true))

  let waiting = clean.readiness(
    number: 2, draft: false, base: "main", parts: GithubMerge.parts(of: 2, in: blockedBelow))

  #expect(!waiting.allows(bypass: false))
  #expect(waiting.allows(bypass: true))
}

@Test func offersOnlyTheMergeMethodsItKnows() throws {
  let offered = try merge("clean", methods: #"["MERGE","SQUASH","OCTOPUS"]"#)

  #expect(offered.choices == [.merge, .squash])
  #expect(offered.preferredChoice == .squash)
  #expect(try merge("clean").preferredChoice == .merge)
}

@Test func offersTheStatusChangesForEachState() {
  #expect(GithubPullStatusAction.offered(state: .open, draft: true) == [.ready, .close])
  #expect(GithubPullStatusAction.offered(state: .open, draft: false) == [.draft, .close])
  #expect(GithubPullStatusAction.offered(state: .closed, draft: true) == [.reopen])
  #expect(GithubPullStatusAction.offered(state: .merged, draft: false).isEmpty)
}

@Test func onlyAnApprovalOrFileCommentsGoWithoutABody() {
  #expect(GithubReviewEvent.approve.accepts(" ", comments: 0))
  #expect(!GithubReviewEvent.comment.accepts(" \n", comments: 0))
  #expect(GithubReviewEvent.comment.accepts("", comments: 2))
  #expect(!GithubReviewEvent.requestChanges.accepts("", comments: 0))
  #expect(GithubReviewEvent.requestChanges.accepts("Needs a test", comments: 0))
}
