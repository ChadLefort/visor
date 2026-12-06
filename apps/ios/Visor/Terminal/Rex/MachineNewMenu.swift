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
    if sessions != nil || !agents.isEmpty {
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
      } label: {
        Label("New on \(name)", systemImage: "plus")
      }
      .headerPlus()
      .confirmationDialog(
        starting.map { "Where should \($0.agent.name) run?" } ?? "",
        isPresented: Binding(get: { starting != nil }, set: { if !$0 { starting = nil } }),
        titleVisibility: .visible,
        presenting: starting
      ) { start in
        AgentDestinations(
          machines: [RexMachine(member: target?.member, name: name, sessions: sessions ?? [])],
          shell: { shell(start) },
          rex: { _, session in startRex(in: session, agent: start) })
      }
    }
  }

  private func pick(_ start: AgentStart) {
    if sessions == nil { return shell(start) }

    starting = start
  }

  private func shell(_ start: AgentStart) {
    TerminalAgents.shared.start(start.agent, in: start.place, from: nil, on: target?.member, app)
  }

  private func startRex(in session: String?, agent start: AgentStart? = nil) {
    let agent = start.map { (id: $0.agent.id, place: $0.place) }

    app.startRex(
      start.map { "Couldn't start \($0.agent.name)" } ?? "Couldn't start a Rex session", on: target?.member,
      hostID: target?.hostID, RexStart.pane(hostID: target?.hostID, in: session, agent: agent))
  }
}
