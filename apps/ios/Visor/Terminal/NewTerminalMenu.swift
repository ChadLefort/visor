import SwiftUI
import VisorKit

struct NewTerminalMenu: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  let workspace: RexWorkspace
  @State private var agents = TerminalAgents.shared
  @State private var machines = RexMachines()
  @State private var starting: AgentStart?

  var body: some View {
    Menu("New", systemImage: "plus") {
      if let here = workspace.current?.session {
        Section {
          Button("New window in \(here.name)", systemImage: "plus.square.on.square") {
            workspace.newWindow(in: here.id)
          }
          Button("Split right", systemImage: "rectangle.split.2x1") { workspace.run(.command(.splitRight)) }
          Button("Split down", systemImage: "rectangle.split.1x2") { workspace.run(.command(.splitDown)) }
        }
      }

      if let rex = workspace.rex, rex.available {
        Section("Rex") {
          ForEach(rex.sessions.filter { $0.id != workspace.session }) { session in
            Button("New window in \(session.name)", systemImage: "plus.square.on.square") {
              workspace.newWindow(in: session.id)
            }
          }

          Button("New Rex session", systemImage: "plus.rectangle.on.rectangle") { workspace.startSession() }
        }
      }

      ForEach(agents.installed(at: host.client.server.origin)) { agent in
        Menu {
          AgentPlaces(projects: host.agentProjects(app)) { place in pick(AgentStart(agent: agent, place: place)) }
        } label: {
          Label {
            Text("New \(agent.name)")
          } icon: {
            AgentMark.image(agent)
          }
        }
      }

      Button("New Visor shell", systemImage: "apple.terminal") { app.path.append(.terminal("home", on: host.member)) }
    }
    .task { await agents.load(host.client) }
    .confirmationDialog(
      starting.map { "Where should \($0.agent.name) run?" } ?? "",
      isPresented: Binding(get: { starting != nil }, set: { if !$0 { starting = nil } }),
      titleVisibility: .visible,
      presenting: starting
    ) { start in
      AgentDestinations(
        machines: destinations,
        shell: { shell(start) },
        rex: { machine, session in run(start, on: machine, in: session) })
    }
  }

  private var destinations: [RexMachine] {
    guard let member = host.member else { return machines.machines }

    return [RexMachine(member: member, name: member.name, sessions: workspace.rex?.sessions ?? [])]
  }

  private func pick(_ start: AgentStart) {
    Task {
      if host.member == nil { await machines.load(app) }

      if destinations.isEmpty {
        shell(start)
      } else {
        starting = start
      }
    }
  }

  private func shell(_ start: AgentStart) {
    agents.start(start.agent, in: start.place, from: nil, on: host.member, app)
  }

  private func run(_ start: AgentStart, on machine: RexMachine, in session: String?) {
    let call = RexStart.pane(in: session, agent: (id: start.agent.id, place: start.place))

    if machine.member?.url == host.member?.url { return workspace.perform(nil, call) }

    app.startRex("Couldn't start \(start.agent.name)", on: machine.member, call)
  }
}
