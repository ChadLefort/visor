import SwiftUI
import VisorKit

/// An issue as the board lists it: its key, summary, assignee and type, and its status where the
/// list isn't already grouped by it.
struct JiraIssueRow: View {
  let issue: JiraIssue
  let stage: String
  var showsStatus = false

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 6) {
        Text(issue.key).font(.mono(13, weight: .medium)).foregroundStyle(Palette.stage(stage))

        if let parent = issue.parent {
          Text("in \(parent.key)").font(.mono(12)).foregroundStyle(Palette.dim)
        }

        Spacer(minLength: 4)

        if let progress = issue.subtaskCount, progress.total > 0 {
          Label("\(progress.done)/\(progress.total)", systemImage: "checklist")
            .font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
        }
      }

      Text(issue.summary).foregroundStyle(Palette.text).lineLimit(2)

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: "jira", size: 18)
        } else {
          Image(systemName: "person.crop.circle.dashed").font(.system(size: 16))
        }
        Text(issue.assignee.map { $0.name.split(separator: " ").first.map(String.init) ?? $0.name } ?? "Unassigned")
        Text("·")
        Text(issue.type)

        Spacer(minLength: 4)

        if showsStatus { StagePill(label: issue.status, stage: stage) }
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
      .lineLimit(1)
    }
    .padding(.vertical, 2)
  }
}
