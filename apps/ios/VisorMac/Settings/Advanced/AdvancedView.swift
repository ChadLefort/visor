import SwiftUI
import VisorKit

struct AdvancedView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var first = ""
  @State private var last = ""

  var body: some View {
    SettingsList {
      Section {
        Toggle(
          "Orchestrator",
          isOn: Binding(
            get: { store.value(.orchestrator)?.bool == true },
            set: { on in
              Task {
                await store.save(
                  app.queries, now: on ? [.orchestrator: .bool(true)] : [:], remove: on ? [] : [.orchestrator])
              }
            })
        )
      } header: {
        Text("Runs")
      } footer: {
        Text("Splits tickets and local tasks into runs. Any chat can start runs without it.")
      }
      .listRowBackground(Palette.panel)

      Section {
        LabeledContent("Port range") {
          HStack(spacing: Space.xs) {
            portField("First port", text: $first)
            Text("to").foregroundStyle(Palette.muted)
            portField("Last port", text: $last)
          }
        }

        if store.value(.managedPortRange) != nil {
          SettingsAction(title: "Custom range") {
            Button("Use Default Range") { Task { await store.save(app.queries, remove: [.managedPortRange]) } }
          }
        }
      } header: {
        Text("Ports")
      } footer: {
        Text("Dev servers Visor starts for a workspace take ports from this range. Press Return to save.")
      }
      .listRowBackground(Palette.panel)
    }
    .onAppear(perform: showRange)
    .onChange(of: store.value(.managedPortRange)) { showRange() }
    .onDisappear { store.discard() }
  }

  private func portField(_ title: String, text: Binding<String>) -> some View {
    TextField(title, text: text, prompt: Text("Default"))
      .labelsHidden()
      .multilineTextAlignment(.trailing)
      .monospacedDigit()
      .boardField()
      .frame(width: 90)
      .onSubmit(saveRange)
  }

  private func showRange() {
    guard case .object(let range) = store.value(.managedPortRange) else {
      first = ""
      last = ""

      return
    }

    first = range["min"]?.number.map { String(Int($0)) } ?? ""
    last = range["max"]?.number.map { String(Int($0)) } ?? ""
  }

  private func saveRange() {
    guard let min = Int(first), let max = Int(last) else { return }

    store.stage(.managedPortRange, .object(["min": .number(Double(min)), "max": .number(Double(max))]))
    Task { await store.save(app.queries) }
  }
}
