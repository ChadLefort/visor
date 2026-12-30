import SwiftUI
import VisorKit

struct AdvancedView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var first = ""
  @State private var last = ""

  var body: some View {
    SettingsList {
      UpdatesSection(store: store)
      NetworkSection(store: store)

      Section {
        Toggle("Orchestrator", isOn: store.flag(.orchestrator))
      } header: {
        Text("Runs")
      } footer: {
        Text("Splits tickets and local tasks into runs. Any chat can start runs without it.")
      }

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
              Button("Use default", action: useDefault)
                .buttonStyle(BoardButtonStyle())
            }
          }
        }
      } header: {
        Text("Ports")
      } footer: {
        Text("Dev servers Visor starts for a workspace take ports from this range. Press Return to save.")
      }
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

  private func useDefault() { Task { await store.save(app.queries, now: [.managedPortRange: .null]) } }

  private func saveRange() {
    if first.isEmpty, last.isEmpty {
      useDefault()

      return
    }

    guard let min = Int(first), let max = Int(last) else {
      store.failure = "Set both ports to a number, or clear both for the default range."

      return
    }

    let range = JSONValue.object(["min": .number(Double(min)), "max": .number(Double(max))])

    Task { await store.save(app.queries, now: [.managedPortRange: range]) }
  }
}
