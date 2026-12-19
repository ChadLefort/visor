import SwiftUI
import VisorKit

extension AppModel {
  func startWork(on key: String, runtime: WorkspaceRuntime) async {
    if let ticket = await attempt("Couldn't start \(key)", { try await $0.startWork(on: key, runtime: runtime) }) {
      show([.conversation(ticket)])
    }
  }
}

struct JiraStartControls: View {
  @Environment(AppModel.self) private var app
  let key: String
  @State private var starting = false
  @State private var runtime = WorkspaceRuntime.host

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
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
      .tint(Palette.accent)
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
  }
}
