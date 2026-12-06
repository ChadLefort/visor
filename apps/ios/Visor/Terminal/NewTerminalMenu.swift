import SwiftUI
import VisorKit

struct NewTerminalMenu: View {
  @Environment(AppModel.self) private var app
  var workspace: RexWorkspace?
  @State private var agents = TerminalAgents.shared
  @State private var machines = RexMachines()
  @State private var starting: AgentStart?

  var body: some View {
    Menu("New", systemImage: "plus") {
      if let workspace, let here = workspace.current?.session {
        Section {
          Button("New window in \(here.name)", systemImage: "plus.square.on.square") {
            workspace.newWindow(in: here.id)
          }
          Button("Split right", systemImage: "rectangle.split.2x1") { workspace.run(.command(.splitRight)) }
          Button("Split down", systemImage: "rectangle.split.1x2") { workspace.run(.command(.splitDown)) }
        }
      }

      if let rex = (workspace?.list ?? app.rex).sessions, rex.available {
        Section("Rex") {
          ForEach(rex.sessions.filter { $0.id != workspace?.session }) { session in
            Button("New window in \(session.name)", systemImage: "plus.square.on.square") {
              newWindow(in: session.id)
            }
          }

          Button("New Rex session", systemImage: "plus.rectangle.on.rectangle") { startSession() }
        }
      }

      ForEach(workspace?.list.hostID == nil ? agents.installed : []) { agent in
        Menu {
          AgentPlaces(projects: app.dashboard?.projects ?? []) { place in pick(AgentStart(agent: agent, place: place)) }
        } label: {
          Label {
            Text("New \(agent.name)")
          } icon: {
            AgentMark.image(agent)
          }
        }
      }

      Button("New Visor shell", systemImage: "apple.terminal") { app.path.append(.terminal("home")) }
    }
    .task { await agents.load(app) }
    .confirmationDialog(
      starting.map { "Where should \($0.agent.name) run?" } ?? "",
      isPresented: Binding(get: { starting != nil }, set: { if !$0 { starting = nil } }),
      titleVisibility: .visible,
      presenting: starting
    ) { start in
      AgentDestinations(
        machines: machines.machines,
        shell: { agents.start(start.agent, in: start.place, from: nil, app) },
        rex: { machine, session in run(start, on: machine, in: session) })
    }
  }

  private func pick(_ start: AgentStart) {
    Task {
      await machines.load(app)

      if machines.machines.isEmpty {
        agents.start(start.agent, in: start.place, from: nil, app)
      } else {
        starting = start
      }
    }
  }

  private func run(_ start: AgentStart, on machine: RexMachine, in session: String?) {
    let call = RexStart.pane(hostID: nil, in: session, agent: (id: start.agent.id, place: start.place))

    if machine.member == nil, let workspace { return workspace.perform(nil, call) }

    app.startRex("Couldn't start \(start.agent.name)", on: machine.member, hostID: nil, call)
  }

  private func newWindow(in session: String) {
    if let workspace { return workspace.newWindow(in: session) }

    app.startRex("Couldn't open a Rex window", on: nil, hostID: nil, RexStart.pane(hostID: nil, in: session))
  }

  private func startSession() {
    if let workspace { return workspace.startSession() }

    app.startRex("Couldn't start a Rex session", on: nil, hostID: nil, RexStart.pane(hostID: nil, in: nil))
  }
}
