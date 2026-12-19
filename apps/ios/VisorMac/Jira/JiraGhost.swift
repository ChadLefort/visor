import SwiftUI
import VisorKit

extension GhostSamples {
  fileprivate static let jiraBoard = decode(
    #"{"name":"Board","columns":[\#(jiraColumns.map { #"{"name":"\#($0)","statuses":[{"id":"\#($0)","name":"\#($0)"}]}"# }.joined(separator: ","))],"stages":{}}"#,
    as: JiraBoard.self)

  fileprivate static let jiraColumns = ["To Do", "In Progress", "Code Review", "Done"]

  fileprivate static let jiraIssues: [JiraIssue] = decode(
    (0..<8).map { index in
      #"{"key":"GHOST-\#(index + 100)","summary":"\#(line(index))","status":"To Do","type":"Story","priority":"Medium","updated":"2026-01-01T09:00:00.000Z"}"#
    })

  /// The board's lanes, each with a few of the sample issues, fewer to the right as a board usually has.
  fileprivate static var jiraLanes: [ShownJiraColumn] {
    jiraColumns.enumerated().map { index, name in
      let count = max(3 - index / 2, 1)

      return ShownJiraColumn(name: name, lanes: [], issues: Array(jiraIssues.dropFirst(index * 2).prefix(count)))
    }
  }
}

/// The board while its issues load: its own lanes and cards with sample issues redacted into bones, as wide as the
/// loaded board's lanes.
struct JiraBoardGhost: View {
  let drag: BoardDrag

  var body: some View {
    if let board = GhostSamples.jiraBoard {
      let lanes = GhostSamples.jiraLanes

      GeometryReader { geometry in
        HStack(alignment: .top, spacing: JiraView.gap) {
          ForEach(Array(lanes.enumerated()), id: \.offset) { index, lane in
            VStack(spacing: Space.sm) {
              JiraColumnHeader(column: lane, board: board, drag: drag, look: JiraColumn.header).ghost(index * 4)

              ForEach(Array(lane.issues.enumerated()), id: \.offset) { row, issue in
                JiraCard(issue: issue, in: lane, of: board, linked: false, look: .desk)
                  .ghost(index * 4 + row + 1, label: index == 0 && row == 0 ? "Loading the board" : nil)
              }
              .padding(.horizontal, Space.sm)
            }
            .frame(width: JiraView.laneWidth(in: geometry.size.width, count: lanes.count))
            .frame(maxHeight: .infinity, alignment: .top)
            .jiraLane()
          }
        }
      }
      .jiraLanesRoom()
    }
  }
}

extension View {
  /// The board's room around its lanes, as the desktop's main area: lanes scroll under its sides, never to the
  /// window's edge.
  func jiraLanesRoom() -> some View {
    padding(.horizontal, Space.lg).padding(.bottom, Space.xl)
  }
}
