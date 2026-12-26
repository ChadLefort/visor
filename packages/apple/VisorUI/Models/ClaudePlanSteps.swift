import SwiftUI
import VisorKit

struct ClaudePlanSteps: View {
  @Environment(AppModel.self) private var app
  let logins: ModelLogins
  @State private var checking = false
  @State private var problem: String?

  private let plan = ClaudePlan.shared

  var body: some View {
    Section {
      Text(plan.about).foregroundStyle(Palette.muted)

      step(1, plan.install) { CopyableCommand(command: plan.installCommand, label: "Copy the install command") }
      step(2, plan.signIn) { CopyableCommand(command: plan.command, label: "Copy the sign-in command") }
      step(3, plan.after) {}
    }
    .fixedSize(horizontal: false, vertical: true)
    .listRowBackground(Palette.panel)

    Section {
      HStack {
        if let problem { Text(problem).foregroundStyle(Palette.red) }

        Spacer()

        Button("Check again", systemImage: "arrow.clockwise") { Task { await check() } }.disabled(checking)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func step(_ number: Int, _ words: String, @ViewBuilder command: () -> some View) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text("\(number).").monospacedDigit().foregroundStyle(Palette.muted)

      VStack(alignment: .leading, spacing: 8) {
        Text(words)
        command()
      }
    }
  }

  private func check() async {
    checking = true
    problem = await logins.checkAgain(app) ? nil : logins.status.problem ?? plan.missing
    checking = false
  }
}
