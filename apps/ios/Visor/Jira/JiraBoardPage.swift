import Foundation
import Observation
import VisorKit

@Observable
final class JiraBoardPage {
  let model = JiraBoardModel()
  let reading = Resource<(issues: [JiraIssue], subtasks: [JiraIssue])>()
  var narrowing = JiraBoardFilter()
  var column: String?
  var results: [JiraIssue]?
  private(set) var searching = false

  var board: JiraBoard? { model.board }
  var boards: JiraBoards? { model.boards }
  var drag: BoardDrag { model.drag }
  var issues: [JiraIssue]? { reading.value?.issues }
  private var subtasks: [JiraIssue] { reading.value?.subtasks ?? [] }

  func cards(_ board: JiraBoard) -> [JiraIssue] {
    let issues = drag.pending(issues ?? [])

    return issues + board.subtaskCards(issues: issues, subtasks: drag.pending(subtasks))
  }

  func onBoard(_ board: JiraBoard, backlog: Bool) -> [JiraIssue] {
    let hidden = backlog ? nil : board.backlogColumn

    return cards(board).filter { hidden == nil || board.column(of: $0) != hidden }
  }

  func shownColumns(_ board: JiraBoard, cards: [JiraIssue], backlog: Bool) -> [ShownJiraColumn] {
    let hidden = backlog ? nil : board.backlogColumn
    let shown = cards.filter(narrowing.holds)

    return board.shownColumns.compactMap { item in
      guard item.name != hidden, column == nil || column == item.name else { return nil }

      return ShownJiraColumn(
        name: item.name, lanes: item.lanes, issues: shown.filter { board.column(of: $0) == item.name })
    }
  }

  var backlogCount: Int {
    guard let board, let backlog = board.backlogColumn else { return 0 }

    return cards(board).count { board.column(of: $0) == backlog }
  }

  func load(_ app: AppModel) async {
    await reading.load(app.client) { try await model.loadIssues($0) }
  }

  func search(_ app: AppModel) async {
    let typed = narrowing.text.trimmingCharacters(in: .whitespaces)

    guard !typed.isEmpty else { return }

    searching = true

    defer { searching = false }

    let found = await app.attempt("Couldn't search Jira") {
      try await $0.searchJira(typed)
    }

    if let found { results = found }
  }

  func lift(_ issue: JiraIssue, _ app: AppModel) {
    guard drag.transitions(of: issue) == nil, let client = app.client else { return }

    Task { _ = try? await drag.read(issue, client) }
  }

  func drop(
    _ keys: [String], on column: String, cards: [JiraIssue], board: JiraBoard, app: AppModel,
    settle: @escaping (_ changed: Bool) -> String
  ) {
    guard keys.count == 1, let issue = cards.first(where: { $0.key == keys.first }), let client = app.client else {
      return
    }

    drag.land()

    Task {
      defer { drag.landed() }

      let transitions: [JiraTransition]

      do {
        transitions = try await drag.read(issue, client)
      } catch {
        drag.refuse(settle(false), "Couldn't read where \(issue.key) can move: \(error.localizedDescription)")

        return
      }

      let outcome = board.drop(issue, on: column, transitions: transitions)
      let noted = settle(outcome != .stays)

      switch outcome {
      case .stays: break
      case .unreachable: drag.refuse(noted, "Jira has no move from \(issue.status) to \(column).")
      case .move(let move): await take(move, for: issue, noting: noted, app: app)
      case .choose(let moves): drag.choice = .init(issue: issue, column: noted, moves: moves)
      }
    }
  }

  func take(_ move: JiraTransition, for issue: JiraIssue, noting column: String, app: AppModel) async {
    guard let client = app.client else { return }

    drag.notices[column] = nil
    drag.moves[issue.key] = move
    drag.dropped += 1

    do {
      try await client.move(issue.key, by: move)
    } catch is CancellationError {
    } catch {
      drag.refuse(column, "Couldn't move \(issue.key) to \(move.status): \(error.localizedDescription)")
    }

    drag.forget(issue)
    await load(app)
    drag.moves[issue.key] = nil
  }
}
