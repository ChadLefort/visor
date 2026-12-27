import SwiftUI
import VisorKit

struct JiraColumn: View {
  let column: ShownJiraColumn
  let board: JiraBoard
  let drag: BoardDrag
  let linked: Set<String>
  let onMove: (JiraIssue) -> Void
  let onLift: (JiraIssue) -> Void
  let onDrop: ([String]) -> Void
  let onRefresh: () async -> Void
  @State private var targeted = false

  private var refuses: Bool { drag.refuses(column.name, on: board) }

  var body: some View {
    VStack(spacing: 0) {
      JiraColumnHeader(column: column, board: board, drag: drag)

      ScrollView {
        LazyVStack(spacing: 8) {
          if let notice = drag.notices[column.name] {
            JiraNotice(text: notice) { drag.notices[column.name] = nil }
          }

          ForEach(column.issues) { issue in
            card(issue)
          }

          if column.issues.isEmpty {
            Text("Nothing here").font(.subheadline).foregroundStyle(Palette.dim).padding(.vertical, 24)
          }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 12)
      }
      .clipShape(UnevenRoundedRectangle(bottomLeadingRadius: 14, bottomTrailingRadius: 14))
      .ringRefreshable { await onRefresh() }
    }
    .background(targeted && !refuses ? Palette.active : Palette.panelDark, in: .rect(cornerRadius: 14))
    .overlay {
      RoundedRectangle(cornerRadius: 14)
        .strokeBorder(targeted && !refuses ? Palette.accent : Palette.borderSubtle, lineWidth: targeted ? 2 : 1)
    }
    .opacity(refuses ? 0.55 : 1)
    .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
    .accessibilityElement(children: .contain)
    .accessibilityLabel("\(column.name), \(column.issues.count) issues")
    .accessibilityIdentifier("jira-column-\(column.name)")
  }

  private func card(_ issue: JiraIssue) -> some View {
    NavigationLink(value: Route.jiraIssue(issue.key)) {
      JiraCard(issue: issue, in: column, of: board, linked: linked.contains(issue.key))
        .contentShape(.contextMenuPreview, .rect(cornerRadius: 10))
    }
    .buttonStyle(.plain)
    .opacity(drag.lifted?.key == issue.key ? 0.4 : 1)
    .draggable(issue.key)
    .onDragSessionUpdated { session in
      switch session.phase {
      case .initial, .active: if drag.carry(issue) { onLift(issue) }
      case .ended, .dataTransferCompleted: drag.letGo(issue)
      default: break
      }
    }
    .contextMenu {
      NewPaneButton(routes: [.jira, .jiraIssue(issue.key)])

      Button("Move to…", systemImage: "arrow.right.circle") { onMove(issue) }
    }
    .accessibilityAction(named: "Move to…") { onMove(issue) }
  }
}
