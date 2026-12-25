import Foundation
import Observation
import VisorKit

@Observable
final class JiraBoardPage {
  let model = JiraBoardModel()
  var narrowing = JiraBoardFilter()
  var column: String?
  var results: [JiraIssue]?
  private(set) var searching = false

  var drag: BoardDrag { model.drag }

  func board(_ app: AppModel) -> JiraBoard? { model.board(app.queries) }

  func boards(_ app: AppModel) -> JiraBoards? { model.boards(app.queries) }

  func reading(_ app: AppModel) -> (issues: Cached<[JiraIssue]>, subtasks: Cached<[JiraIssue]>)? {
    model.issueQueries(app.queries).map { (app.queries[$0.issues], app.queries[$0.subtasks]) }
  }

  func issues(_ app: AppModel) -> [JiraIssue]? { reading(app)?.issues.value }

  func cards(_ board: JiraBoard, _ app: AppModel) -> [JiraIssue] {
    let issues = issues(app) ?? []
    let subtasks = reading(app)?.subtasks.value ?? []

    return issues + board.subtaskCards(issues: issues, subtasks: subtasks)
  }

  func onBoard(_ board: JiraBoard, backlog: Bool, _ app: AppModel) -> [JiraIssue] {
    let hidden = backlog ? nil : board.backlogColumn

    return cards(board, app).filter { hidden == nil || board.column(of: $0) != hidden }
  }

  func shownColumns(_ board: JiraBoard, cards: [JiraIssue], backlog: Bool) -> [ShownJiraColumn] {
    let hidden = backlog ? nil : board.backlogColumn
    let shown = Dictionary(grouping: cards.filter(narrowing.holds), by: board.column(of:))

    return board.shownColumns.compactMap { item in
      guard item.name != hidden, column == nil || column == item.name else { return nil }

      return ShownJiraColumn(name: item.name, lanes: item.lanes, issues: shown[item.name] ?? [])
    }
  }

  func backlogCount(_ app: AppModel) -> Int {
    guard let board = board(app), let backlog = board.backlogColumn else { return 0 }

    return cards(board, app).count { board.column(of: $0) == backlog }
  }

  func watch(_ app: AppModel) async {
    let settings = app.queries[SettingsService.snapshot]

    await settings.load()

    guard let reading = reading(app) else { return await settings.watch() }

    async let issues: Void = reading.issues.watch()
    async let subtasks: Void = reading.subtasks.watch()
    async let shape: Void = settings.watch()

    _ = await (issues, subtasks, shape)
  }

  func refresh(_ app: AppModel) async {
    await app.queries[SettingsService.snapshot].refresh()

    guard let reading = reading(app) else { return }

    async let issues: Void = reading.issues.refresh()
    async let subtasks: Void = reading.subtasks.refresh()

    _ = await (issues, subtasks)
  }

  func search(_ app: AppModel) async {
    let typed = narrowing.text.trimmingCharacters(in: .whitespaces)

    guard !typed.isEmpty else { return }

    searching = true

    defer { searching = false }

    let found = await app.attempt("Couldn't search Jira") { _ in
      try await app.queries.fetch(JiraService.search(typed))
    }

    if let found { results = found }
  }

  func lift(_ issue: JiraIssue, _ app: AppModel) {
    Task {
      if let read = try? await app.queries.fetch(JiraService.transitions(of: issue.key)) { drag.know(read, for: issue) }
    }
  }

  func drop(
    _ keys: [String], on column: String, cards: [JiraIssue], board: JiraBoard, app: AppModel,
    settle: @escaping (_ changed: Bool) -> String
  ) {
    guard keys.count == 1, let issue = cards.first(where: { $0.key == keys.first }) else { return }

    drag.land()

    Task {
      defer { drag.landed() }

      let transitions: [JiraTransition]

      do {
        transitions = try await app.queries.fetch(JiraService.transitions(of: issue.key))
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
    drag.notices[column] = nil

    let shown = model.issueQueries(app.queries).map { [$0.issues, $0.subtasks] } ?? []

    drag.dropped += 1

    do {
      try await app.queries.mutate(JiraService.move(issue.key, by: move, shown: shown))
    } catch is CancellationError {
    } catch {
      drag.refuse(column, "Couldn't move \(issue.key) to \(move.status): \(error.localizedDescription)")
    }
  }
}
