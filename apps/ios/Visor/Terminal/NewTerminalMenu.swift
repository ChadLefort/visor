import SwiftUI
import VisorKit

/// The terminals' +: a new window in a Rex session, a new Rex session, an agent, or a Visor shell. In
/// a Rex terminal its own session comes first, with splits of the pane on screen, and what it makes
/// shows in place; from the list, it opens.
struct NewTerminalMenu: View {
  @Environment(AppModel.self) private var app
  var workspace: RexWorkspace?
  @State private var agents = TerminalAgents.shared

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
          AgentPlaces { place in agents.start(agent, in: place, from: nil, app) }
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
  }

  private func newWindow(in session: String) {
    if let workspace { return workspace.newWindow(in: session) }

    open("Couldn't open a Rex window") { client in
      try await RexConnection.act(client, session: session, block: nil, .command(.newTab))
    }
  }

  private func startSession() {
    if let workspace { return workspace.startSession() }

    open("Couldn't start a Rex session", RexConnection.startSession)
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
