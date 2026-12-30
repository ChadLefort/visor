import SwiftUI
import VisorKit

struct JiraStartControls: View {
  @Environment(AppModel.self) private var app
  let key: String
  var title = "Start in Development"
  var label: String?
  var identifier = "jira-start"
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
          Text(starting ? "Starting…" : title)
        }
        .fontWeight(.semibold)
      }
      .glassButton(prominent: true)
      .foregroundStyle(Palette.onAccent)
      .tint(Palette.accent)
      .disabled(starting)
      .accessibilityLabel(label ?? (starting ? "Starting…" : title))
      .accessibilityIdentifier(identifier)
    }
    .task(id: key) { await app.queries[VmsService.runsIn(ticket: key)].load() }
  }
}
