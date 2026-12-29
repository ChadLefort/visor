import SwiftUI
import VisorKit

struct JiraStartControls: View {
  @Environment(AppModel.self) private var app
  let key: String
  @State private var starting = false
  @State private var pick: RunsIn.Pick?

  var body: some View {
    HStack(spacing: 10) {
      RuntimeChoice(key: key, pick: $pick).disabled(starting)

      Spacer()

      Button {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: key, in: pick)
        }
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "play.fill")
          Text(starting ? "Starting…" : "Start in Development")
        }
        .fontWeight(.semibold)
      }
      .glassButton(prominent: true)
      .foregroundStyle(Palette.onAccent)
      .tint(Palette.accent)
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
    .task(id: key) { await app.queries[VmsService.runsIn(ticket: key)].load() }
  }
}
