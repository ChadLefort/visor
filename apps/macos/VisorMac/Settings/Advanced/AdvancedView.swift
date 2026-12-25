import SwiftUI
import VisorKit

struct AdvancedView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var first = ""
  @State private var last = ""

  var body: some View {
    SettingsList {
      NetworkSection(store: store)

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
            Text("to").foregroundStyle(Palette.muted).fixedSize()
            portField("Last port", text: $last)

            if let count {
              Text("\(count) \(count == 1 ? "port" : "ports")").foregroundStyle(Palette.muted).fixedSize()
            }

            if store.value(.managedPortRange) != nil {
              Button("Use default") { Task { await store.save(app.queries, remove: [.managedPortRange]) } }
                .buttonStyle(BoardButtonStyle())
            }
          }
        }
      } header: {
        Text("Ports")
      } footer: {
        Text("Dev servers Visor starts for a workspace take ports from this range. Press Return to save.")
      }
      .listRowBackground(Palette.panel)

      UpdatesSection(store: store)
    }
    .onAppear(perform: showRange)
    .onChange(of: store.value(.managedPortRange)) { showRange() }
  }

  private var count: Int? {
    guard let min = Int(first), let max = Int(last), max >= min else { return nil }

    return max - min + 1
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

    first = range["min"]?.integer.map { String($0) } ?? ""
    last = range["max"]?.integer.map { String($0) } ?? ""
  }

  private func saveRange() {
    guard let min = Int(first), let max = Int(last) else { return }

    let range = JSONValue.object(["min": .number(Double(min)), "max": .number(Double(max))])

    Task { await store.save(app.queries, now: [.managedPortRange: range]) }
  }
}
