import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- the server filters the list, not the phone
/// Unstarted Jira tickets assigned to the owner in the default board's Building statuses. The list comes from the
/// dashboard, which leaves out every ticket already on the board; `assigned` is only the read that refreshes it.
struct AssignedTickets: View {
  let candidates: [Dashboard.JiraState.Candidate]
  let assigned: Resource<[Dashboard.JiraState.Candidate]>
  let empty: String?
  let folds: Folds

  var body: some View {
    GroupHeader(
      title: "Assigned", count: candidates.count, counting: "tickets", closed: folds.contains(Self.key),
      fold: { folds.toggle(Self.key) }
    ) {
      BrandMark.jira.image.resizable().scaledToFit().frame(width: 18, height: 18).accessibilityHidden(true)
    }
    .listHeader()

    if !folds.contains(Self.key) {
      list
    }
  }

  private static let key = "assigned"

  @ViewBuilder private var list: some View {
    if let problem = assigned.problem {
      Text(problem).font(.footnote).foregroundStyle(Palette.red).padding(.horizontal, 16).padding(.top, 8)
    } else if assigned.value != nil, candidates.isEmpty, let empty {
      Text(empty).cardFooter()
    }

    if !candidates.isEmpty {
      RowGroup(inset: 16) {
        ForEach(candidates) { AssignedTicketRow(candidate: $0) }
      }
    }
  }
}
