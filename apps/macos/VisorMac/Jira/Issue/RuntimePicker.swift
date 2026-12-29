import SwiftUI
import VisorKit

struct RuntimePicker: View {
  @Environment(AppModel.self) private var app
  let key: String
  @Binding var pick: RunsIn.Pick?
  @State private var open = false

  var body: some View {
    if let runsIn = app.queries[VmsService.runsIn(ticket: key)].value, !runsIn.choices.isEmpty {
      let vm = runsIn.resolved(pick)

      Button(runsIn.label(of: vm), systemImage: (vm == nil ? WorkspaceRuntime.host : .vm).symbol) { open.toggle() }
        .buttonStyle(ToolbarButtonStyle())
        .help("Where the work runs")
        .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
          RunsInPicker(choices: runsIn.choices, selected: vm) { pick = $0 }
        }
    }
  }
}
