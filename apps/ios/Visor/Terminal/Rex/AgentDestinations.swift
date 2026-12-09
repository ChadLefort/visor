import SwiftUI
import VisorKit

struct AgentStart: Equatable {
  let agent: AgentCLI
  let place: AgentPlace

  func shell(on member: LinkMember?, _ app: AppModel) {
    TerminalAgents.shared.start(agent, in: place, from: nil, on: member, app)
  }
}

struct AgentMenus: View {
  let agents: [AgentCLI]
  let projects: [Project]
  let pick: (AgentStart) -> Void

  var body: some View {
    ForEach(agents) { agent in
      Menu {
        AgentPlaces(projects: projects) { place in pick(AgentStart(agent: agent, place: place)) }
      } label: {
        Label {
          Text("New \(agent.name)")
        } icon: {
          AgentMark.image(agent)
        }
      }
    }
  }
}

extension View {
  func agentDestinations(
    _ starting: Binding<AgentStart?>, machines: [RexMachine], member: LinkMember?,
    rex: @escaping (AgentStart, RexMachine, String?) -> Void
  ) -> some View {
    modifier(AgentDestinations(starting: starting, machines: machines, member: member, rex: rex))
  }
}

private struct AgentDestinations: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var starting: AgentStart?
  let machines: [RexMachine]
  let member: LinkMember?
  let rex: (AgentStart, RexMachine, String?) -> Void

  func body(content: Content) -> some View {
    content.confirmationDialog(
      starting.map { "Where should \($0.agent.name) run?" } ?? "",
      isPresented: Binding(get: { starting != nil }, set: { if !$0 { starting = nil } }),
      titleVisibility: .visible,
      presenting: starting
    ) { start in
      Button("Visor shell") { start.shell(on: member, app) }

      ForEach(machines) { machine in
        let on = machines.count > 1 ? " on \(machine.name)" : ""

        Button("New Rex session\(on)") { rex(start, machine, nil) }

        ForEach(machine.sessions) { session in
          Button("New window in \(session.name)\(on)") { rex(start, machine, session.id) }
        }
      }
    }
  }
}
