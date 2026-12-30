import SwiftUI
import VisorKit

struct AssignedTicketRow: View {
  let candidate: Dashboard.JiraState.Candidate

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

      JiraStartControls(
        key: candidate.key, title: "Start", label: "Start \(candidate.key): \(candidate.summary)",
        identifier: "assigned-start-\(candidate.key)")
    }
    .listRowSurface()
  }
}
