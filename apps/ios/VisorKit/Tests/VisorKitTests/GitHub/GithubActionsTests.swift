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

private struct MergeFixtures: Decodable {
  struct Readiness: Decodable {
    struct Merge: Decodable {
      let status: String
      let bypass: Bool
    }

    struct Pull: Decodable {
      let number: Int
      let draft: Bool
      let base: String
    }

    let name: String
    let merge: Merge
    let pull: Pull
    let stack: GithubStack?
    let parts: [Int]
    let reason: String?
    let skippable: Bool
  }

  struct StatusActions: Decodable {
    let state: PullState
    let draft: Bool
    let editable: Bool
    let actions: [String]
  }

  let readiness: [Readiness]
  let statusActions: [StatusActions]
}

private func mergeFixtures() throws -> MergeFixtures {
  try sharedFixture("packages/shared/src/github/pull-merge.fixtures.json")
}

@Test func waitsForWhatTheWebWaitsFor() throws {
  for item in try mergeFixtures().readiness {
    let parts = GithubMerge.parts(of: item.pull.number, in: item.stack)
    let readiness = try merge(item.merge.status, bypass: item.merge.bypass)
      .readiness(number: item.pull.number, draft: item.pull.draft, base: item.pull.base, parts: parts)

    #expect(parts.map(\.number) == item.parts, "\(item.name)")
    #expect(readiness == GithubMergeReadiness(reason: item.reason, skippable: item.skippable), "\(item.name)")
  }
}

@Test func offersTheStatusChangesForEachState() throws {
  for item in try mergeFixtures().statusActions {
    let offered = GithubPullStatusAction.offered(state: item.state, draft: item.draft, editable: item.editable)

    #expect(offered.map(\.rawValue) == item.actions, "\(item.state.rawValue)")
  }
}

@Test func mergesWithoutWaitingOnlyWhenTheOwnerSkipsWhatCanBeSkipped() throws {
  let blocked = try merge("blocked", bypass: true).readiness(number: 1, draft: false, base: "main", parts: [])
  let conflicting = try merge("conflicting", bypass: true).readiness(number: 1, draft: false, base: "main", parts: [])

  #expect(!blocked.allows(bypass: false))
  #expect(blocked.allows(bypass: true))
  #expect(!conflicting.allows(bypass: true))
  #expect(try merge("clean").readiness(number: 1, draft: false, base: "main", parts: []).allows(bypass: false))
}

@Test func offersOnlyTheMergeMethodsItKnows() throws {
  let offered = try merge("clean", methods: #"["MERGE","SQUASH","OCTOPUS"]"#)

  #expect(offered.choices == [.merge, .squash])
  #expect(offered.preferredChoice == .squash)
  #expect(try merge("clean").preferredChoice == .merge)
}

@Test func onlyAnApprovalOrFileCommentsGoWithoutABody() {
  #expect(GithubReviewEvent.approve.accepts(" ", comments: 0))
  #expect(!GithubReviewEvent.comment.accepts(" \n", comments: 0))
  #expect(GithubReviewEvent.comment.accepts("", comments: 2))
  #expect(!GithubReviewEvent.requestChanges.accepts("", comments: 0))
  #expect(GithubReviewEvent.requestChanges.accepts("Needs a test", comments: 0))
}
