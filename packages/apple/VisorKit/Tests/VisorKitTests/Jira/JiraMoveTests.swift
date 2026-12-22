import Foundation
import Testing

@testable import VisorKit

private struct ReachableCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let statuses: [String]
  let current: String
  let transitions: [JiraTransition]?
  let expected: [String]

  var testDescription: String { name }
}

private struct StartableCase: Decodable, Sendable, CustomTestStringConvertible {
  struct Issue: Decodable, Sendable {
    let key: String
    let status: String
    let statusId: String?
    let assigneeAccountId: String?
    let viewer: String
    let started: Bool?
  }

  let name: String
  let board: JiraBoard
  let issue: Issue
  let expected: Bool

  var testDescription: String { name }
}

private func transition(_ id: String, _ status: String) -> JiraTransition {
  JiraTransition(id: id, name: "Move to \(status)", status: status, statusCategory: nil)
}

@Test(arguments: try sharedFixture("packages/shared/src/jira/jira-reachable.fixtures.json", as: [ReachableCase].self))
private func reachesLikeTypeScript(_ item: ReachableCase) {
  #expect(
    JiraBoard.reachableStatuses(item.statuses, from: item.current, transitions: item.transitions) == item.expected)
}

@Test(arguments: try sharedFixture("packages/shared/src/jira/jira-startable.fixtures.json", as: [StartableCase].self))
private func startsLikeTypeScript(_ item: StartableCase) {
  #expect(
    item.board.isStartable(
      key: item.issue.key, status: item.issue.status, statusId: item.issue.statusId,
      assigneeAccountId: item.issue.assigneeAccountId, viewer: item.issue.viewer,
      started: item.issue.started ?? false) == item.expected)
}

@Test func picksTheDropsTransitionAsTheWebDoes() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let moves: [JiraTransition] = try fixture("jira-transitions.json")
  let issue = try #require(issues.first { $0.key == "TEST-415" })

  // Code Review's other status, Ready for QA, has no transition in, so the one that does is taken.
  #expect(
    board.drop(issue, on: "Code Review", transitions: moves) == .move(try #require(moves.first { $0.id == "14" })))
  #expect(board.drop(issue, on: "QA", transitions: moves).choices?.map(\.status) == ["In QA", "QA Passed"])
  #expect(board.drop(issue, on: "In Progress", transitions: moves) == .stays)
  #expect(board.drop(issue, on: "Code Review", transitions: [transition("1", "Done")]) == .unreachable)
}

@Test func takesTheFirstTransitionToAStatus() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let issue = try #require(issues.first { $0.key == "TEST-419" })
  let moves = [transition("31", "QA Passed"), transition("32", "QA Passed")]

  #expect(board.drop(issue, on: "QA", transitions: moves) == .move(moves[0]))
}

@Test func aMovedIssueGoesByItsNewStatusName() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let issue = try #require(issues.first { $0.key == "TEST-415" })
  let moved = issue.moved(to: "QA Passed", category: "done")

  #expect(issue.statusId == "3")
  #expect(moved.status == "QA Passed")
  #expect(moved.statusId == nil)
  #expect(moved.statusCategory == "done")
  #expect(board.column(of: moved) == "QA")
  #expect(board.reachable(moved, in: "QA", transitions: nil) == ["In QA"])
}

extension JiraDrop {
  fileprivate var choices: [JiraTransition]? {
    if case .choose(let moves) = self { moves } else { nil }
  }
}
