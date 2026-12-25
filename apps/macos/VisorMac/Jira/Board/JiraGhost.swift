import SwiftUI
import VisorKit

struct JiraGhost: View {
  @State private var drag = BoardDrag()

  var body: some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      PlaceHeader(mark: BrandMark.jira.image, tint: Palette.blue, title: "Jira") {
      } actions: {
      }
      .padding(.horizontal, Space.lg)
      .padding(.top, DesktopPage.top)

      JiraBoardGhost(board: nil, drag: drag).padding(.top, ControlHeight.regular + DesktopPage.gap)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

/// The board while its issues load: its own lanes and cards with sample issues redacted into bones, as wide as the
/// loaded board's lanes.
struct JiraBoardGhost: View {
  let board: JiraBoard?
  let drag: BoardDrag

  var body: some View {
    if let board = board ?? GhostSamples.jiraBoard {
      let lanes = GhostSamples.jiraLanes(board)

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
