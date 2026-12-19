import SwiftUI
import VisorKit

struct JiraIssueRow: View {
  let issue: JiraIssue
  let stage: String
  let linked: Bool
  var showsStatus = false

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 6) {
        Text(issue.key).font(.mono(13, weight: .medium)).foregroundStyle(Palette.stage(stage))

        if let parent = issue.parent {
          Text("in \(parent.key)").font(.mono(12)).foregroundStyle(Palette.dim)
        }

        Spacer(minLength: 4)

        if linked { LinkedMark() }

        if let progress = issue.subtaskCount, progress.total > 0 {
          Label("\(progress.done)/\(progress.total)", systemImage: "checklist")
            .font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
        }
      }

      Text(issue.summary).foregroundStyle(Palette.text).lineLimit(2)

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: .jira, size: 18)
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

struct LinkedMark: View {
  var tint = Palette.dim

  var body: some View {
    Image(systemName: "link").font(.caption.weight(.semibold)).foregroundStyle(tint)
      .accessibilityLabel("Linked to a chat")
  }
}
