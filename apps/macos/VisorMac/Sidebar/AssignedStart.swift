import SwiftUI
import VisorKit

struct AssignedStart: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var runtime = StartRuntime.project
  @State private var starting = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      RuntimeChoice(runtime: $runtime)
        .labelStyle(.iconOnly)
        .menuStyle(.button)
        .buttonStyle(.plain)
        .menuIndicator(.hidden)
        .fixedSize()
        .hint("Workspace runtime: \(runtime.title)")

      Button("Start \(candidate.key)", systemImage: "play") {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: candidate.key, runtime: runtime)
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(RowButtonStyle())
      .hint("Start \(candidate.key)")
    }
    .font(.system(size: 13))
    .foregroundStyle(Palette.muted)
    .disabled(starting)
  }
}
