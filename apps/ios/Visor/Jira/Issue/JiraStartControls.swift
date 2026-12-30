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
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 10) {
        choice
        Spacer()
        start
      }

      VStack(alignment: .leading, spacing: 10) {
        choice
        start
      }
    }
    .task(id: key) { await app.queries[VmsService.runsIn(ticket: key)].load() }
  }

  private var choice: some View { RuntimeChoice(key: key, pick: $pick).disabled(starting) }

  private var start: some View {
    Button {
      Task {
        starting = true

        defer { starting = false }

        await app.startWork(on: key, in: pick)
      }
    } label: {
      Label(starting ? "Starting…" : title, systemImage: "play.fill").fontWeight(.semibold)
    }
    .glassButton(prominent: true)
    .foregroundStyle(Palette.onAccent)
    .tint(Palette.accent)
    .disabled(starting)
    .accessibilityLabel(label ?? (starting ? "Starting…" : title))
    .accessibilityIdentifier(identifier)
  }
}
