import SwiftUI
import VisorKit

struct MachineNewMenu: View {
  @Environment(AppModel.self) private var app
  let name: String
  var target: RexTarget?
  let sessions: [RexSessions.Session]?
  var agents: [AgentCLI] = []
  var projects: [Project] = []
  @State private var starting: AgentStart?

  var body: some View {
    Menu {
      if let sessions {
        Section("Rex") {
          Button("New Rex session", systemImage: "plus.rectangle.on.rectangle") { startRex(in: nil) }

          ForEach(sessions) { session in
            Button("New window in \(session.name)", systemImage: "plus.square.on.square") {
              startRex(in: session.id)
            }
          }
        }
      }

      AgentMenus(agents: agents, projects: projects, pick: pick)

      Button("New Visor shell", systemImage: "apple.terminal") {
        app.path.append(.terminal("home", on: target?.member))
      }
    } label: {
      Label("New on \(name)", systemImage: "plus")
    }
    .headerPlus()
    .agentDestinations(
      $starting, machines: [RexMachine(member: target?.member, name: name, sessions: sessions ?? [])],
      member: target?.member
    ) { start, _, session in
      startRex(in: session, agent: start)
    }
  }

  private func pick(_ start: AgentStart) {
    if sessions == nil { return start.shell(on: target?.member, app) }

    starting = start
  }

  private func startRex(in session: String?, agent start: AgentStart? = nil) {
    let agent = start.map { (id: $0.agent.id, place: $0.place) }

    app.startRex(
      start.map { "Couldn't start \($0.agent.name)" } ?? "Couldn't start a Rex session", on: target?.member,
      RexStart.pane(in: session, agent: agent))
  }
}
