import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Environment(AppModel.self) private var app
  let key: String
  @Binding var pick: RunsIn.Pick?

  var body: some View {
    if let runsIn = app.queries[VmsService.runsIn(ticket: key)].value, !runsIn.choices.isEmpty {
      let vm = runsIn.resolved(pick)

      Menu {
        Picker(VmWords.shared.runsIn, selection: Binding(get: { RunsIn.Pick(vm) }, set: { pick = $0 })) {
          ForEach(runsIn.choices) { Label($0.label, systemImage: $0.symbol).tag(RunsIn.Pick($0.vm)) }
        }
      } label: {
        Label(runsIn.label(of: vm), systemImage: (vm == nil ? WorkspaceRuntime.host : .vm).symbol).font(.subheadline)
      }
    }
  }
}
