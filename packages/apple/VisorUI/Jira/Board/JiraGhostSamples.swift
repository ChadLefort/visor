import VisorKit

extension GhostSamples {
  static let jiraBoard = decode(
    #"{"name":"Board","columns":[\#(jiraColumns.map { #"{"name":"\#($0)","statuses":[{"id":"\#($0)","name":"\#($0)"}]}"# }.joined(separator: ","))],"stages":{},"projectKeys":[]}"#,
    as: JiraBoard.self)

  private static let jiraColumns = ["To Do", "In Progress", "Code Review", "Done"]

  static let jiraIssues: [JiraIssue] = decode(
    (0..<8).map { index in
      #"{"key":"GHOST-\#(index + 100)","summary":"\#(line(index))","status":"To Do","type":"Story","priority":"Medium","updated":"2026-01-01T09:00:00.000Z"}"#
    })

  static func jiraLanes(_ board: JiraBoard) -> [ShownJiraColumn] {
    let hidden = board.backlogColumn

    return board.shownColumns.filter { $0.name != hidden }.enumerated().map { index, column in
      let count = max(3 - index / 2, 1)

      return ShownJiraColumn(
        name: column.name, lanes: column.lanes, issues: Array(jiraIssues.dropFirst(index * 2).prefix(count)))
    }
  }
}
