import SwiftUI
import VisorKit

struct ConversationLookSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var sides: Bool?

  var body: some View {
    Section {
      Toggle(
        "Messages on opposite sides",
        isOn: Binding(get: { sides ?? app.dashboard?.messageSides ?? false }, set: saveSides)
      )
      .disabled(app.client == nil || sides != nil)
      Toggle(
        "Show thinking",
        isOn: Binding(
          get: { store.value(.showThinking)?.bool ?? false },
          set: { on in
            Task {
              await store.save(
                app.queries, now: on ? [.showThinking: .bool(true)] : [:], remove: on ? [] : [.showThinking])
            }
          }
        ))
    } header: {
      Text("Conversations")
    } footer: {
      Text("All devices.")
    }
    .listRowBackground(Palette.panel)
  }

  private func saveSides(_ on: Bool) {
    sides = on

    Task {
      await store.saveAppearance(app, "messageSides", on ? .bool(true) : nil)
      sides = nil
    }
  }
}
