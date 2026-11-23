import SwiftUI
import VisorKit

/// The terminals' +: a new window in a Rex session, a new Rex session, an agent, or a Visor shell. In
/// a Rex terminal its own session comes first, with splits of the pane on screen, and what it makes
/// shows in place; from the list, it opens. An agent asks where it runs once there's Rex to run it in.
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

      if let rex = app.rex.sessions, rex.available {
        Section("Rex") {
          ForEach(rex.sessions.filter { $0.id != workspace?.session }) { session in
            Button("New window in \(session.name)", systemImage: "plus.square.on.square") {
              newWindow(in: session.id)
            }
          }

          Button("New Rex session", systemImage: "plus.rectangle.on.rectangle") { startSession() }
        }
      }

      ForEach(agents.installed) { agent in
        Menu {
          AgentPlaces { place in pick(AgentStart(agent: agent, place: place)) }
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

  /// With no Rex on any machine, the agent starts in a Visor shell without asking.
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

  /// Starts the agent in a new Rex session, or a new window in `session`, on `machine`, and opens it.
  /// On another Visor the app switches there to show it.
  private func run(_ start: AgentStart, on machine: RexMachine, in session: String?) {
    let agent = (id: start.agent.id, place: start.place)
    let call: (VisorClient) async throws -> (session: String, block: String)? = { client in
      guard let session else { return try await RexConnection.startSession(client, agent: agent) }

      return try await RexConnection.act(
        client, session: session, block: nil, .newAgent(agent: agent.id, place: agent.place))
    }

    guard let member = machine.member else {
      if let workspace { return workspace.perform(nil, call) }

      return open("Couldn't start \(start.agent.name)", call)
    }

    app.perform("Couldn't start \(start.agent.name)") { _ in
      guard let pane = try await call(machine.client) else { return }

      app.openThere([.terminals, .rexTerminal(session: pane.session, block: pane.block)], on: member)
    }
  }

  private func newWindow(in session: String) {
    if let workspace { return workspace.newWindow(in: session) }

    open("Couldn't open a Rex window") { client in
      try await RexConnection.act(client, session: session, block: nil, .command(.newTab))
    }
  }

  private func startSession() {
    if let workspace { return workspace.startSession() }

    open("Couldn't start a Rex session") { try await RexConnection.startSession($0) }
  }

  private func open(
    _ what: String, _ call: @escaping (VisorClient) async throws -> (session: String, block: String)?
  ) {
    app.perform(what) { client in
      let pane = try await call(client)

      await app.rex.load(client)

      if let pane { app.path.append(.rexTerminal(session: pane.session, block: pane.block)) }
    }
  }
}
