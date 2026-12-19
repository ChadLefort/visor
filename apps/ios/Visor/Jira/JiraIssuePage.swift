import Foundation
import Observation
import VisorKit

@Observable
final class JiraIssuePage {
  let key: String
  let issue = Resource<JiraIssueDetail>()
  let board = JiraBoardModel()
  var comment = ""
  private(set) var sending = false

  init(_ key: String) {
    self.key = key
  }

  func load(_ app: AppModel) async {
    async let detailRead: Void = issue.load(app.client) { try await $0.jiraIssue(key) }

    if board.boards == nil { await board.loadBoards(app.client) }

    await detailRead
  }

  func canStart(_ detail: JiraIssueDetail, _ app: AppModel) -> Bool {
    guard let defaultBoard = board.boards?.defaultBoard else { return false }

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

    let sent: Void? = await app.attempt("Couldn't comment on \(key)") {
      try await $0.comment(on: key, comment)
    }

    guard sent != nil else { return false }

    comment = ""

    return true
  }
}
