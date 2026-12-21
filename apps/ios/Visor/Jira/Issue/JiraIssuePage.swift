import Foundation
import Observation
import VisorKit

@Observable
final class JiraIssuePage {
  let key: String
  let board = JiraBoardModel()
  var comment = ""
  private(set) var sending = false

  init(_ key: String) {
    self.key = key
  }

  func issue(_ app: AppModel) -> Cached<JiraIssueDetail> { app.queries[JiraService.issue(key)] }

  func watch(_ app: AppModel) async {
    async let detail: Void = issue(app).watch()
    async let settings: Void = app.queries[SettingsService.snapshot].watch()

    _ = await (detail, settings)
  }

  func refresh(_ app: AppModel) async { await issue(app).refresh() }

  func canStart(_ detail: JiraIssueDetail, _ app: AppModel) -> Bool {
    guard let defaultBoard = board.boards(app.queries)?.defaultBoard else { return false }

    let admitted =
      app.dashboard?.tickets.contains { $0.key == key } == true
      || app.dashboard?.chats?.contains { $0.key == key } == true

    return defaultBoard.isStartable(detail, admitted: admitted)
  }

  // oxlint-disable-next-line visor/comments -- Jira's API has no comment threads
  // Jira's API has no threads.
  func reply(to item: JiraComment) {
    let quote = item.body.trimmingCharacters(in: .whitespacesAndNewlines).split(
      separator: "\n", omittingEmptySubsequences: false
    )
    .prefix(6).map { "> \($0)".trimmingCharacters(in: .whitespaces) }.joined(separator: "\n")
    let mention = item.author.map { "[@\($0.name)](mention:\($0.accountId)) " } ?? ""

    comment = "\(quote)\n\n\(mention)"
  }

  func send(_ app: AppModel) async -> Bool {
    sending = true

    defer { sending = false }

    guard await app.attempt("Couldn't comment on \(key)", JiraService.comment(on: key, comment)) != nil else {
      return false
    }

    comment = ""

    return true
  }
}
