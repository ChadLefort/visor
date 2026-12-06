import Observation
import VisorKit

struct RexMachine: Identifiable {
  let member: LinkMember?
  let name: String
  let sessions: [RexSessions.Session]

  var id: String { member?.url ?? "shown" }
}

enum RexReach {
  case offline(String)
  case noRex
  case sessions([RexSessions.Session])

  var online: Bool { if case .offline = self { false } else { true } }

  var available: [RexSessions.Session]? { if case .sessions(let sessions) = self { sessions } else { nil } }

  var sessions: [RexSessions.Session] { if case .sessions(let sessions) = self { sessions } else { [] } }
}

struct LinkedRex: Identifiable {
  let member: LinkMember
  let reach: RexReach
  var machine: RexMachine?
  var agents: [AgentCLI]?

  var id: String { member.url }
}

@Observable
final class RexMachines {
  private(set) var shown: RexMachine?
  private(set) var linked: [LinkedRex] = []
  private(set) var agents: [String: [AgentCLI]] = [:]
  @ObservationIgnored private var asked = 0

  var machines: [RexMachine] { [shown].compactMap(\.self) + linked.compactMap(\.machine) }

  private static func shownName(_ app: AppModel) -> String {
    let link = app.group.link

    return app.viewing?.name ?? link?.members.first { $0.url == link?.selfURL }?.name ?? "This Visor"
  }

  func load(_ app: AppModel) async {
    guard let client = app.client else {
      shown = nil
      linked = []

      return
    }

    async let others: Void = loadOthers(app)

    await app.rex.load(client)

    shown = app.rex.sessions.flatMap { rex in
      rex.available ? RexMachine(member: nil, name: Self.shownName(app), sessions: rex.sessions) : nil
    }

    await others
  }

  func loadOthers(_ app: AppModel) async {
    guard let client = app.client, let link = app.group.link else {
      linked = []

      return
    }

    asked += 1

    let ask = asked
    let members = link.others(besides: app.viewing?.url)
    let known = Set(agents.keys)
    var found: [String: LinkedRex] = [:]

    await withTaskGroup(of: LinkedRex?.self) { reads in
      for member in members {
        let askAgents = !known.contains(member.url)

        reads.addTask { await Self.read(member, app: app, besides: client, askAgents: askAgents) }
      }

      for await host in reads {
        guard let host, ask == asked, app.client?.server.origin == client.server.origin else { continue }

        found[host.id] = host
        if let installed = host.agents { agents[host.id] = installed }
        linked = members.compactMap { member in found[member.url] ?? linked.first { $0.id == member.url } }
      }
    }
  }

  private static func read(
    _ member: LinkMember, app: AppModel, besides shown: VisorClient, askAgents: Bool
  ) async -> LinkedRex? {
    if let problem = app.group.now(on: member)?.error { return LinkedRex(member: member, reach: .offline(problem)) }

    do {
      let client = try await app.linkedClient(member)

      guard client.server.origin != shown.server.origin else { return nil }

      async let installed = askAgents ? try? AgentCLI.installed(client) : nil

      let rex = try await RexConnection.sessions(client)
      let agents = await installed

      guard rex.available else { return LinkedRex(member: member, reach: .noRex, agents: agents) }

      return LinkedRex(
        member: member, reach: .sessions(rex.sessions),
        machine: RexMachine(member: member, name: member.name, sessions: rex.sessions),
        agents: agents)
    } catch {
      if (error as? VisorError)?.signedOut == true { app.forgetLinked(member) }

      return LinkedRex(member: member, reach: .offline(LinkedGroup.problem(error, instance: member)))
    }
  }
}
