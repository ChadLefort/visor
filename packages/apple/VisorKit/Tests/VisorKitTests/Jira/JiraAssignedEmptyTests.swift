import Foundation
import Testing

@testable import VisorKit

private struct AssignedEmptyCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let board: JiraBoard
  let expected: String

  var testDescription: String { name }
}

@Test(
  arguments: try sharedFixture(
    "packages/shared/src/jira/jira-assigned-empty.fixtures.json", as: [AssignedEmptyCase].self))
private func saysWhereAssignedTicketsComeFromLikeTypeScript(_ item: AssignedEmptyCase) {
  #expect(item.board.assignedEmpty == item.expected)
  #expect(item.board.startsWork == (item.expected != Contract.shared.assignedEmpty.none))
}
