import SwiftUI
import VisorKit

struct JiraCard: View {
  struct Look {
    var spacing: CGFloat = 8
    var key: Font = .mono(12, weight: .medium)
    var chip: Font = .caption2.weight(.medium)
    var summary: Font = .subheadline.weight(.medium)
    var summaryLineSpacing: CGFloat = 0
    var summaryTracking: CGFloat = 0
    var keyHeight: CGFloat = 0
    var detail: Font = .caption
    var avatar: CGFloat = 20
    var unassigned: CGFloat? = 17
    var unassignedSymbol = "person.crop.circle.dashed"
    var mark: CGFloat = 14
    var markBox: CGFloat = 14
    var padding = EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12)
    var radius: CGFloat = 10
    var border = Palette.border
    var showsType = true
    var parentSummary = true
    var subtasksBesideKey = false
    var priorityMark = false
    var outlinesMine = true
    var checksApproved = false
    var linkAccent = false
  }

  let issue: JiraIssue
  let stage: String
  let linked: Bool
  let chip: Bool
  let look: Look
  let visor: String?

  init(
    issue: JiraIssue, in column: ShownJiraColumn, of board: JiraBoard, linked: Bool, look: Look = Look(),
    visor: String? = nil
  ) {
    self.issue = issue
    self.linked = linked
    self.look = look
    self.visor = visor
    stage = board.stage(status: issue.status, category: issue.statusCategory)
    chip = column.lanes.first.map { !board.holds($0, status: issue.status, statusId: issue.statusId) } ?? false
  }

  var body: some View {
    VStack(alignment: .leading, spacing: look.spacing) {
      HStack(spacing: 8) {
        Text(issue.key).font(look.key).foregroundStyle(Palette.dim)

        if look.subtasksBesideKey, let progress = issue.subtaskCount, progress.total > 0 {
          Text("\(progress.done) of \(progress.total) \(progress.total == 1 ? "sub-task" : "sub-tasks")")
            .font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
        }

        if chip {
          HStack(spacing: 4) {
            if look.checksApproved, stage == "approved" {
              Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy))
            } else {
              Circle().fill(Palette.stage(stage)).frame(width: 6, height: 6)
            }
            Text(issue.status)
          }
          .font(look.chip)
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .stageColors(stage)
        }

        Spacer(minLength: 4)

        if linked { LinkedMark(tint: look.linkAccent ? Palette.accent : Palette.dim) }
      }
      .frame(minHeight: look.keyHeight)

      if let parent = issue.parent {
        if look.parentSummary {
          Text("Sub-task of \(Text(parent.key).font(.mono(11)).foregroundStyle(Palette.text)) \(parent.summary)")
            .font(look.detail).foregroundStyle(Palette.muted).lineLimit(1)
        } else {
          Text("Sub-task of \(Text(parent.key).font(.mono(12)))").font(.system(size: 12)).foregroundStyle(Palette.dim)
            .lineLimit(1)
            .padding(.top, -4)
        }
      }

      Text(issue.summary).font(look.summary).tracking(look.summaryTracking).foregroundStyle(Palette.text)
        .lineSpacing(look.summaryLineSpacing)
        .padding(.vertical, look.summaryLineSpacing / 2)
        .multilineTextAlignment(.leading)

      if let visor {
        HStack(spacing: 6) {
          StillMascot(size: look.mark, glows: false).frame(width: look.markBox, height: look.markBox)
          Text("Visor · \(visor)").lineLimit(1)
        }
        .font(look.detail)
        .foregroundStyle(Palette.accent)
      }

      if !look.subtasksBesideKey, let progress = issue.subtaskCount, progress.total > 0 {
        Label(
          "\(progress.done) of \(progress.total) \(progress.total == 1 ? "sub-task" : "sub-tasks") done",
          systemImage: "checklist"
        )
        .font(look.detail).foregroundStyle(Palette.dim)
      }

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: .jira, size: look.avatar)
        } else if let unassigned = look.unassigned {
          Image(systemName: look.unassignedSymbol).font(.system(size: unassigned))
        }

        Text(issue.assignee?.name ?? "Unassigned").lineLimit(1)

        Spacer(minLength: 4)

        if look.showsType {
          Text(issue.type).lineLimit(1)
          Text("·")
        }

        HStack(spacing: 5) {
          if look.priorityMark { JiraPriorityMark(priority: issue.priority) }
          Text(issue.priority).lineLimit(1)
        }
      }
      .font(look.detail)
      .foregroundStyle(Palette.dim)
    }
    .padding(look.padding)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel, in: .rect(cornerRadius: look.radius))
    .overlay {
      RoundedRectangle(cornerRadius: look.radius)
        .strokeBorder(
          (look.outlinesMine && issue.mine == true) || visor != nil ? Palette.accent.opacity(0.45) : look.border)
    }
    .contentShape(.dragPreview, .rect(cornerRadius: look.radius))
    .accessibilityElement(children: .combine)
  }
}
