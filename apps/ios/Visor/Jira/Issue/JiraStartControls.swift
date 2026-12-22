import SwiftUI
import VisorKit

struct JiraStartControls: View {
  @Environment(AppModel.self) private var app
  let key: String
  @State private var starting = false
  @State private var runtime = StartRuntime.project

  var body: some View {
    HStack(spacing: 10) {
      RuntimeChoice(runtime: $runtime).disabled(starting)

      Spacer()

      Button {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: key, runtime: runtime)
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
  }
}
