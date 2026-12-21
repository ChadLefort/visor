import SwiftUI
import VisorKit

struct AssignedStart: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var runtime = WorkspaceRuntime.host
  @State private var starting = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      RuntimeChoice(runtime: $runtime)
        .labelStyle(.iconOnly)
        .menuStyle(.button)
        .menuIndicator(.hidden)
        .fixedSize()
        .hint(runtime == .host ? "Workspace runtime: Host" : "Workspace runtime: Dev container")

      Button("Start \(candidate.key)", systemImage: "play") {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: candidate.key, runtime: runtime)
        }
      }
      .labelStyle(.iconOnly)
      .hint("Start \(candidate.key)")
    }
    .buttonStyle(.plain)
    .font(.system(size: 13))
    .foregroundStyle(Palette.muted)
    .disabled(starting)
  }
}
