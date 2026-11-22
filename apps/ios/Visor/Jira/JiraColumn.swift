import SwiftUI
import VisorKit

/// One board column: its name, how many it holds and its first status's colour on top, its cards
/// scrolling under them, and while a card is carried, whether it can land here.
struct JiraColumn: View {
  struct Shown {
    let name: String
    let lanes: [JiraBoard.Lane]
    let issues: [JiraIssue]
  }

  let column: Shown
  let board: JiraBoard
  let drag: BoardDrag
  let onMove: (JiraIssue) -> Void
  let onLift: (JiraIssue?) -> Void
  let onDrop: ([String]) -> Void
  let onRefresh: () async -> Void
  @State private var targeted = false

  private var reachable: [String]? { drag.reachable(column.name, on: board) }
  private var refuses: Bool { drag.refuses(column.name, on: board) }

  var body: some View {
    VStack(spacing: 0) {
      header

      ScrollView {
        LazyVStack(spacing: 8) {
          if let notice = drag.notices[column.name] {
            Notice(text: notice) { drag.notices[column.name] = nil }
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
      .refreshable { await onRefresh() }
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

  // Sticky above the cards, and while a card is carried, where it would go or why it can't.
  private var header: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        Circle().fill(Palette.stage(stage(column.lanes.first?.name))).frame(width: 8, height: 8)
        Text(column.name).font(.headline).foregroundStyle(Palette.text).lineLimit(1)
        Text("\(column.issues.count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.dim)
        Spacer(minLength: 0)
      }

      if let issue = drag.lifted, let reachable {
        Group {
          if refuses {
            Label("No move from \(issue.status)", systemImage: "nosign")
          } else if !reachable.isEmpty {
            Label(reachable.joined(separator: " or "), systemImage: "arrow.down.to.line")
          }
        }
        .font(.caption)
        .foregroundStyle(refuses ? Palette.dim : Palette.accent)
        .lineLimit(2)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  private func card(_ issue: JiraIssue) -> some View {
    NavigationLink(value: Route.jiraIssue(issue.key)) {
      JiraCard(
        issue: issue, stage: stage(issue.status, issue.statusCategory),
        // A card in any status but its column's first says which, as the web's does.
        chip: column.lanes.first.map { !board.holds($0, status: issue.status, statusId: issue.statusId) } ?? false)
    }
    .buttonStyle(.plain)
    .opacity(drag.lifted?.key == issue.key ? 0.4 : 1)
    .draggable(issue.key)
    .onDragSessionUpdated { session in
      switch session.phase {
      case .initial, .active:
        drag.carrying = true

        if drag.lifted?.key != issue.key { onLift(issue) }
      // Not while it's ending: the drop lands after that, where the board still is.
      case .ended, .dataTransferCompleted:
        drag.carrying = false

        if drag.lifted?.key == issue.key { onLift(nil) }
      default: break
      }
    }
    .contextMenu {
      Button("Move to…", systemImage: "arrow.right.circle") { onMove(issue) }
    }
    .accessibilityAction(named: "Move to…") { onMove(issue) }
  }

  private func stage(_ status: String?, _ category: String? = nil) -> String {
    status.map { board.stage(status: $0, category: category) } ?? "new"
  }
}

/// Why a drop on the column didn't move the card, until it's let go.
private struct Notice: View {
  let text: String
  let onDismiss: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
      Text(text).font(.footnote).foregroundStyle(Palette.text).frame(maxWidth: .infinity, alignment: .leading)
      Button("Dismiss", systemImage: "xmark", action: onDismiss)
        .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
    }
    .padding(10)
    .background(Palette.red.opacity(0.12), in: .rect(cornerRadius: 10))
  }
}

/// An issue's card, as the web's: its key, and its status where that isn't its column's first, the
/// issue it's a sub-task of, its summary and sub-tasks done, then who has it, its type and priority.
private struct JiraCard: View {
  let issue: JiraIssue
  let stage: String
  let chip: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Text(issue.key).font(.mono(12, weight: .medium)).foregroundStyle(Palette.dim)

        if chip {
          HStack(spacing: 4) {
            Circle().fill(Palette.stage(stage)).frame(width: 6, height: 6)
            Text(issue.status)
          }
          .font(.caption2.weight(.medium))
          .foregroundStyle(Palette.stage(stage).mix(with: Palette.text, by: 0.3))
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .background(Palette.stage(stage).opacity(0.14), in: .capsule)
        }
      }

      if let parent = issue.parent {
        Text("Sub-task of \(Text(parent.key).font(.mono(11)).foregroundStyle(Palette.text)) \(parent.summary)")
          .font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Text(issue.summary).font(.subheadline.weight(.medium)).foregroundStyle(Palette.text)
        .multilineTextAlignment(.leading)

      if let progress = issue.subtaskCount, progress.total > 0 {
        Label(
          "\(progress.done) of \(progress.total) \(progress.total == 1 ? "sub-task" : "sub-tasks") done",
          systemImage: "checklist"
        )
        .font(.caption).foregroundStyle(Palette.dim)
      }

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: "jira", size: 20)
        } else {
          Image(systemName: "person.crop.circle.dashed").font(.system(size: 17))
        }

        Text(issue.assignee?.name ?? "Unassigned").lineLimit(1)

        Spacer(minLength: 4)

        Text(issue.type).lineLimit(1)
        Text("·")
        Text(issue.priority).lineLimit(1)
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel, in: .rect(cornerRadius: 10))
    .overlay {
      RoundedRectangle(cornerRadius: 10)
        .strokeBorder(issue.mine == true ? Palette.accent.opacity(0.45) : Palette.border)
    }
    .contentShape(.dragPreview, .rect(cornerRadius: 10))
    .contentShape(.contextMenuPreview, .rect(cornerRadius: 10))
    .accessibilityElement(children: .combine)
  }
}
