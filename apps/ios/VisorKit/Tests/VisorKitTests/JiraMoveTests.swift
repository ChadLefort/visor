import Foundation
import Testing

@testable import VisorKit

/// The cases `apps/app/src/web/jira/reachable.test.ts` runs too.
private struct ReachableCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let statuses: [String]
  let current: String
  let transitions: [JiraTransition]?
  let expected: [String]

  var testDescription: String { name }
}

private let cases: [ReachableCase] = {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appending(path: "../../../../../apps/app/src/web/jira/reachable.fixtures.json")
    .standardized

  return (try? JSONDecoder().decode([ReachableCase].self, from: Data(contentsOf: url))) ?? []
}()

private func fixture<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
  let url = try #require(Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil))

  return try JSONDecoder().decode(type, from: Data(contentsOf: url))
}

private func transition(_ id: String, _ status: String) -> JiraTransition {
  JiraTransition(id: id, name: "Move to \(status)", status: status, statusCategory: nil)
}

@Test func reachableFixturesLoad() {
  #expect(cases.count >= 5)
}

@Test(arguments: cases)
private func reachesLikeTypeScript(_ item: ReachableCase) {
  #expect(
    JiraBoard.reachableStatuses(item.statuses, from: item.current, transitions: item.transitions) == item.expected)
}

@Test func picksTheDropsTransitionAsTheWebDoes() throws {
  let board = try #require(try fixture("jira-settings.json", as: JiraBoards.self).board(nil))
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
  let board = try #require(try fixture("jira-settings.json", as: JiraBoards.self).board(nil))
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let issue = try #require(issues.first { $0.key == "TEST-419" })
  let moves = [transition("31", "QA Passed"), transition("32", "QA Passed")]

  // In QA to QA Passed stays in the QA column, a move within it.
  #expect(board.drop(issue, on: "QA", transitions: moves) == .move(moves[0]))
}

@Test func aMovedIssueGoesByItsNewStatusName() throws {
  let board = try #require(try fixture("jira-settings.json", as: JiraBoards.self).board(nil))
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
