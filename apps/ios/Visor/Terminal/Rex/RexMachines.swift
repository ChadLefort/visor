import Observation
import VisorKit

struct RexMachine: Identifiable {
  let member: LinkMember?
  let name: String
  let client: VisorClient
  let sessions: [RexSessions.Session]

  var id: String { member?.url ?? "shown" }
}

struct LinkedRex: Identifiable {
  enum State {
    case offline(String)
    case noRex
    case rex(RexMachine)
  }

  let member: LinkMember
  let state: State

  var id: String { member.url }

  var online: Bool { if case .offline = state { false } else { true } }

  var sessions: [RexSessions.Session] { if case .rex(let machine) = state { machine.sessions } else { [] } }
}

@Observable
final class RexMachines {
  private(set) var shown: RexMachine?
  private(set) var linked: [LinkedRex] = []
  @ObservationIgnored private var asked = 0

  var machines: [RexMachine] {
    [shown].compactMap(\.self) + linked.compactMap { if case .rex(let machine) = $0.state { machine } else { nil } }
  }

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

    async let others: Void = loadLinked(app)

    await app.rex.load(client)

    shown = app.rex.sessions.flatMap { rex in
      rex.available ? RexMachine(member: nil, name: Self.shownName(app), client: client, sessions: rex.sessions) : nil
    }

    await others
  }

  func loadLinked(_ app: AppModel) async {
    guard let client = app.client, let link = app.group.link else {
      linked = []

      return
    }

    asked += 1

    let ask = asked
    let members = link.others(besides: app.viewing?.url)
    var found: [String: LinkedRex] = [:]

    await withTaskGroup(of: LinkedRex?.self) { reads in
      for member in members { reads.addTask { await Self.read(member, app: app, besides: client) } }

      for await host in reads {
        guard let host, ask == asked, app.client?.server.origin == client.server.origin else { continue }

        found[host.id] = host
        linked = members.compactMap { member in found[member.url] ?? linked.first { $0.id == member.url } }
      }
    }
  }

  private static func read(_ member: LinkMember, app: AppModel, besides shown: VisorClient) async -> LinkedRex? {
    if let problem = app.group.now(on: member)?.error { return LinkedRex(member: member, state: .offline(problem)) }

    do {
      let client = try await app.linkedClient(member)

      guard client.server.origin != shown.server.origin else { return nil }

      let rex = try await RexConnection.sessions(client)

      guard rex.available else { return LinkedRex(member: member, state: .noRex) }

      return LinkedRex(
        member: member,
        state: .rex(RexMachine(member: member, name: member.name, client: client, sessions: rex.sessions)))
    } catch {
      if (error as? VisorError)?.signedOut == true { app.forgetLinked(member) }

      return LinkedRex(member: member, state: .offline(LinkedGroup.problem(error, instance: member)))
    }
  }
}
