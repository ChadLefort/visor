import Foundation
import Testing

@testable import VisorKit

struct StatusChoicesTests {
  private func board(id: Int?) throws -> JiraBoard {
    let id = id.map { "\"id\": \($0)," } ?? ""

    return try JSONDecoder().decode(
      JiraBoard.self,
      from: Data(
        """
        {\(id) "name": "Board", "projectKeys": [], "columns": [
          {"name": "Open", "statuses": [{"id": "1", "name": "To Do"}, {"id": "2", "name": "In Review"}]},
          {"name": "Done", "statuses": [{"id": "3", "name": "in review"}, {"id": "4", "name": "Done"}]}],
          "stages": {}, "backlog": "todo"}
        """.utf8))
  }

  @Test func listsTheBoardsStatusesOnceThenSavedOnesItLacks() throws {
    let choices = StatusChoices(board: try board(id: 7), saved: ["done", "Blocked"])

    #expect(choices.names == ["To Do", "In Review", "done", "Blocked"])
    #expect(choices.missing("Blocked"))
    #expect(!choices.missing("done"))
    #expect(choices.setting("To Do", true) == ["To Do", "done", "Blocked"])
    #expect(choices.setting("done", false) == ["Blocked"])
  }

  @Test func addsTypedNamesInTheBoardsSpelling() throws {
    let choices = StatusChoices(board: try board(id: 7), saved: ["Done"])

    #expect(choices.adding("in review, QA, done") == ["In Review", "Done", "QA"])
  }

  @Test func offersNothingFromABoardNotReadFromJira() throws {
    #expect(StatusChoices(board: try board(id: nil), saved: []).names.isEmpty)
  }
}
