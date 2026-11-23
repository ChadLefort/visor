import Observation
import SwiftUI
import VisorKit

/// A machine with Rex the phone can reach: the Visor shown, or another in the owner's linked group.
struct RexMachine: Identifiable {
  /// The linked Visor it is, or nil for the Visor shown.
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

/// An agent picked from the terminals' +, and the folder it starts in, waiting to hear where it runs.
struct AgentStart: Equatable {
  let agent: AgentCLI
  let place: AgentPlace
}

/// Where a new agent runs: a Visor shell, a new Rex session, or a new window in one of the Rex
/// sessions on each machine with Rex. The machine is named only when there's more than one.
struct AgentDestinations: View {
  let machines: [RexMachine]
  let shell: () -> Void
  /// The machine to run it on, and the session for a new window there, or nil for a new session.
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
