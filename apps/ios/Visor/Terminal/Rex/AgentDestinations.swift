import SwiftUI
import VisorKit

struct AgentStart: Equatable {
  let agent: AgentCLI
  let place: AgentPlace
}

struct AgentDestinations: View {
  let machines: [RexMachine]
  let shell: () -> Void
  let rex: (RexMachine, String?) -> Void

  var body: some View {
    Button("Visor shell", action: shell)

    ForEach(machines) { machine in
      let on = machines.count > 1 ? " on \(machine.name)" : ""

      Button("New Rex session\(on)") { rex(machine, nil) }

      ForEach(machine.sessions) { session in
        Button("New window in \(session.name)\(on)") { rex(machine, session.id) }
      }
    }
  }
}
