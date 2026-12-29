import SwiftUI
import VisorKit

struct AssignedStart: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var pick: RunsIn.Pick?
  @State private var starting = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      RuntimeChoice(key: candidate.key, pick: $pick)
        .labelStyle(.iconOnly)
        .menuStyle(.button)
        .buttonStyle(.plain)
        .menuIndicator(.hidden)
        .fixedSize()
        .hint(VmWords.shared.runsIn)

      Button("Start \(candidate.key)", systemImage: "play") {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: candidate.key, in: pick)
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(RowButtonStyle())
      .hint("Start \(candidate.key)")
    }
    .font(.system(size: 13))
    .foregroundStyle(Palette.muted)
    .disabled(starting)
    .task(id: candidate.key) { await app.queries[VmsService.runsIn(ticket: candidate.key)].load() }
  }
}
