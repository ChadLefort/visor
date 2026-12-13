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
    .cardHeader()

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
      SwipeCard(inset: 16) {
        ForEach(candidates) { AssignedTicketRow(candidate: $0) }
      }
    }
  }
}

private struct AssignedTicketRow: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var runtime = WorkspaceRuntime.host
  @State private var starting = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      NavigationLink(value: Route.jiraIssue(candidate.key)) {
        HStack(spacing: 10) {
          VStack(alignment: .leading, spacing: 4) {
            Text(candidate.key).font(.mono(13)).foregroundStyle(Palette.dim)
            Text(candidate.summary).foregroundStyle(Palette.text).lineLimit(2).multilineTextAlignment(.leading)
          }

          Spacer(minLength: 0)
          RowChevron()
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("assigned-\(candidate.key)")

      HStack(spacing: 10) {
        RuntimeChoice(runtime: $runtime).disabled(starting)

        Spacer()

        Button {
          Task {
            starting = true

            defer { starting = false }

            await app.startWork(on: candidate.key, runtime: runtime)
          }
        } label: {
          Label(starting ? "Starting…" : "Start", systemImage: "play.fill").fontWeight(.semibold)
        }
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .tint(Palette.accent)
        .disabled(starting)
        .accessibilityLabel("Start \(candidate.key): \(candidate.summary)")
        .accessibilityIdentifier("assigned-start-\(candidate.key)")
      }
    }
    .cardRowSurface()
  }
}
