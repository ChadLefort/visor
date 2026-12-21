import SwiftUI
import VisorKit

struct ShownJiraColumn {
  let name: String
  let lanes: [JiraBoard.Lane]
  let issues: [JiraIssue]

  func stage(on board: JiraBoard) -> String {
    lanes.first.map { board.stage(status: $0.name, category: nil) } ?? "new"
  }
}

struct JiraColumnHeader: View {
  struct Look {
    var title: Font = .headline
    var dot: CGFloat = 8
    var countPill = false
    var padding = EdgeInsets(top: 12, leading: 14, bottom: 12, trailing: 14)
  }

  let column: ShownJiraColumn
  let board: JiraBoard
  let drag: BoardDrag
  var look = Look()

  private var reachable: [String]? { drag.reachable(column.name, on: board) }
  private var refuses: Bool { drag.refuses(column.name, on: board) }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        Circle().fill(Palette.stage(column.stage(on: board))).frame(width: look.dot, height: look.dot)
        Text(column.name).font(look.title).foregroundStyle(Palette.text).lineLimit(1)

        if look.countPill {
          Text("\(column.issues.count)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.dim)
            .padding(.horizontal, 8).padding(.vertical, 1)
            .background(Palette.text.opacity(0.07), in: .capsule)
        } else {
          Text("\(column.issues.count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.dim)
        }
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
    .padding(look.padding)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

struct JiraNotice: View {
  let text: String
  let onDismiss: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
      Text(text).font(.footnote).foregroundStyle(Palette.text).frame(maxWidth: .infinity, alignment: .leading)
      Button("Dismiss", systemImage: "xmark", action: onDismiss)
        .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
        .hint("Dismiss")
    }
    .padding(10)
    .background(Palette.red.opacity(0.12), in: .rect(cornerRadius: 10))
  }
}
