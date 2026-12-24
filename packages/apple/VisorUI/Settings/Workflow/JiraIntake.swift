import SwiftUI
import VisorKit

struct JiraIntake {
  let app: AppModel
  let store: SettingsStore
  @Binding var asking: Bool

  private var on: Bool { store.value(.jiraEnabled)?.bool ?? false }

  var offered: Bool { on || app.dashboard?.jira?.panel == true }

  var isOn: Binding<Bool> {
    Binding(
      get: { on },
      set: { if $0 { asking = true } else { turn(false) } })
  }

  func turn(_ on: Bool) { Task { await store.save(app.queries, now: [.jiraEnabled: .bool(on)]) } }
}

extension View {
  func asksBefore(_ intake: JiraIntake) -> some View {
    confirmationDialog(
      "\(Sentences.shared.jiraIntake)?", isPresented: intake.$asking, titleVisibility: .visible
    ) {
      Button("Turn on") { intake.turn(true) }
    } message: {
      Text("Once Visor's backend restarts, agents start work on new tickets assigned to you without asking.")
    }
  }
}
