import SwiftUI
import VisorKit

struct AssignedTicketRow: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var pick: RunsIn.Pick?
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
        RuntimeChoice(key: candidate.key, pick: $pick).disabled(starting)

        Spacer()

        Button {
          Task {
            starting = true

            defer { starting = false }

            await app.startWork(on: candidate.key, in: pick)
          }
        } label: {
          Label(starting ? "Starting…" : "Start", systemImage: "play.fill").fontWeight(.semibold)
        }
        .glassButton(prominent: true)
        .foregroundStyle(Palette.onAccent)
        .tint(Palette.accent)
        .disabled(starting)
        .accessibilityLabel("Start \(candidate.key): \(candidate.summary)")
        .accessibilityIdentifier("assigned-start-\(candidate.key)")
      }
    }
    .listRowSurface()
    .task(id: candidate.key) { await app.queries[VmsService.runsIn(ticket: candidate.key)].load() }
  }
}
