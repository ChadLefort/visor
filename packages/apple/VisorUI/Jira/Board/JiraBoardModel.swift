import Foundation
import Observation
import VisorKit

@Observable
final class JiraBoardModel {
  let drag = BoardDrag()
  private(set) var choice = UserDefaults.standard.integer(forKey: JiraSettings.board)
  @ObservationIgnored private var read: (snapshot: SettingsSnapshot, boards: JiraBoards?)?

  func boards(_ queries: QueryStore) -> JiraBoards? {
    guard let snapshot = queries[SettingsService.snapshot].value else { return nil }

    if let read, read.snapshot == snapshot { return read.boards }

    let boards = try? JiraBoards(snapshot)

    read = (snapshot, boards)

    return boards
  }

  func board(_ queries: QueryStore) -> JiraBoard? { boards(queries)?.board(chosen: choice) }

  func choose(_ id: Int) {
    choice = id
    UserDefaults.standard.set(choice, forKey: JiraSettings.board)
  }

  func stage(_ status: String, _ category: String?, _ queries: QueryStore) -> String {
    board(queries)?.stage(status: status, category: category) ?? "new"
  }

  func issueQueries(_ queries: QueryStore) -> (issues: Query<[JiraIssue]>, subtasks: Query<[JiraIssue]>)? {
    guard let boards = boards(queries), let board = boards.board(chosen: choice) else { return nil }

    return (JiraService.issues(on: board, of: boards), JiraService.issues(on: board, of: boards, subtasks: true))
  }
}
