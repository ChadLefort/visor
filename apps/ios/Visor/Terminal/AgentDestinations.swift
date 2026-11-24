import Observation
import SwiftUI
import VisorKit

struct RexMachine: Identifiable {
  let member: LinkMember?
  let name: String
  let client: VisorClient
  let sessions: [RexSessions.Session]

  var id: String { member?.url ?? "shown" }
}

/// Every machine with Rex: the Visor shown first, then the others in the linked group. A Visor that
/// doesn't answer has no Rex to offer, so it's left out.
@Observable
final class RexMachines {
  private(set) var machines: [RexMachine] = []

  func load(_ app: AppModel) async {
    guard let client = app.client else {
      machines = []
      return
    }

    let link = app.group.link
    var found: [RexMachine] = []

    await app.rex.load(client)

    if let rex = app.rex.sessions, rex.available {
      let name = link?.members.first { $0.url == link?.selfURL }?.name ?? "This Visor"

      found.append(RexMachine(member: nil, name: name, client: client, sessions: rex.sessions))
    }

    for member in link?.others ?? [] {
      guard let linked = try? await app.linkedClient(member), linked.server.origin != client.server.origin,
        let rex = try? await RexConnection.sessions(linked), rex.available
      else { continue }

      found.append(RexMachine(member: member, name: member.name, client: linked, sessions: rex.sessions))
    }

    machines = found
  }
}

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
