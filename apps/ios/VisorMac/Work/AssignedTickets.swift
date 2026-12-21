import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- the server filters the list, not the Mac
/// Unstarted Jira tickets assigned to the owner in the default board's Building statuses. The list comes from the
/// dashboard, which leaves out every ticket already on the board; `assigned` is only the read that refreshes it.
struct AssignedTickets: View {
  @Environment(\.conversationRowMenu) private var menu
  let candidates: [Dashboard.JiraState.Candidate]
  let assigned: Cached<[Dashboard.JiraState.Candidate]>
  let empty: String?
  let folds: Folds

  static func tag(_ candidate: Dashboard.JiraState.Candidate) -> String { "jira:\(candidate.key)" }

  var body: some View {
    GroupHeader(
      title: "Assigned", count: candidates.count, counting: "tickets", closed: folds.contains(Self.key),
      fold: { folds.toggle(Self.key) }
    ) {
      BrandMark.jira.image.resizable().scaledToFit().frame(width: 18, height: 18).accessibilityHidden(true)
    }
    .cardHeader(open: open && (note != nil || !candidates.isEmpty))

    if open {
      if let note {
        Text(note.text).font(.system(size: 13)).foregroundStyle(note.color)
          .frame(maxWidth: .infinity, minHeight: Space.rowHeight, alignment: .leading)
          .selectionDisabled()
          .cardRow(last: candidates.isEmpty)
      }

      ForEach(candidates) { candidate in
        AssignedTicketRow(candidate: candidate)
          .tag(Self.tag(candidate))
          .cardRow(
            last: candidate.id == candidates.last?.id, chosen: menu?.picked.contains(Self.tag(candidate)) ?? false
          )
          .opensConversationRow(Self.tag(candidate))
      }
    }
  }

  private var open: Bool { !folds.contains(Self.key) }

  private var note: (text: String, color: Color)? {
    if let problem = assigned.problem { return (problem, Palette.red) }

    if assigned.value != nil, candidates.isEmpty, let empty { return (empty, Palette.muted) }

    return nil
  }

  private static let key = "assigned"
}
