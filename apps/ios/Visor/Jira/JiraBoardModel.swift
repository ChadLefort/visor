import Foundation
import Observation
import VisorKit

@Observable
final class JiraBoardModel {
  let boardsRead = Resource<JiraBoards>()
  let drag = BoardDrag()
  // Kept as the web asks for a board: 0 for the default, else Jira's id.
  private(set) var choice = UserDefaults.standard.integer(forKey: AppPreferences.jiraBoard)

  var boards: JiraBoards? { boardsRead.value }

  var board: JiraBoard? { boards?.board(chosen: choice) }

  func choose(_ board: JiraBoard) {
    guard let boards else { return }

    choice = boards.choice(of: board)
    UserDefaults.standard.set(choice, forKey: AppPreferences.jiraBoard)
  }

  func stage(_ status: String, _ category: String?) -> String {
    board?.stage(status: status, category: category) ?? "new"
  }

  func loadBoards(_ client: VisorClient?) async { await boardsRead.load(client) { try await $0.jiraBoards() } }

  func loadIssues(_ client: VisorClient) async throws -> (issues: [JiraIssue], subtasks: [JiraIssue]) {
    boardsRead.set(try await client.jiraBoards())

    guard let boards, let board else { return ([], []) }

    async let read = client.boardIssues(board, of: boards)
    async let parts = client.boardIssues(board, of: boards, subtasks: true)
    let issues = try await read

    return (issues, (try? await parts) ?? [])
  }
}
