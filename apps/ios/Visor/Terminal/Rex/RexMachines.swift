import Foundation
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
  var problem: String?
  var client: VisorClient?
  var list: RexList?

  var id: String { member.url }

  var origin: URL? { client?.server.origin }

  var reach: RexReach {
    if let problem { return .offline(problem) }

    if let error = list?.error { return .offline(LinkedGroup.problem(error, instance: member)) }

    guard let rex = list?.sessions else { return .sessions([]) }

    return rex.available ? .sessions(rex.sessions) : .noRex
  }

  var machine: RexMachine? {
    reach.available.map { RexMachine(member: member, name: member.name, sessions: $0) }
  }
}

enum RexHost: Identifiable {
  case shown(LinkMember?)
  case linked(LinkedRex)

  var id: String { member?.url ?? "shown" }

  var member: LinkMember? {
    switch self {
    case .shown(let member): member
    case .linked(let linked): linked.member
    }
  }

  var name: String { member?.name ?? "This Visor" }
}

@Observable
final class RexMachines {
  private(set) var shown: RexMachine?
  private(set) var linked: [LinkedRex] = []
  @ObservationIgnored private var asked = 0

  var machines: [RexMachine] { [shown].compactMap(\.self) + linked.compactMap(\.machine) }

  func hosts(_ app: AppModel, order: String) -> [RexHost] {
    let link = app.group.link
    let shown = link.flatMap { link in app.viewing ?? link.members.first { $0.url == link.selfURL } }

    return RexHostOrder(order).sorted([.shown(shown)] + linked.map(RexHost.linked), id: \.id)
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
    var found: [String: LinkedRex] = [:]

    await withTaskGroup(of: LinkedRex?.self) { reads in
      for member in members {
        reads.addTask { await Self.read(member, app: app, besides: client) }
      }

      for await host in reads {
        guard let host, ask == asked, app.client?.server.origin == client.server.origin else { continue }

        found[host.id] = host
        linked = members.compactMap { member in found[member.url] ?? linked.first { $0.id == member.url } }
      }
    }
  }

  private static func read(
    _ member: LinkMember, app: AppModel, besides shown: VisorClient
  ) async -> LinkedRex? {
    if let problem = app.group.now(on: member)?.error { return LinkedRex(member: member, problem: problem) }

    let client: VisorClient

    do {
      client = try await app.paneClient(member)
    } catch {
      return LinkedRex(member: member, problem: LinkedGroup.problem(error, instance: member))
    }

    guard client.server.origin != shown.server.origin else { return nil }

    let list = app.linkedRex.list(for: member)

    async let agents: Void = TerminalAgents.shared.load(client)

    await list.load(client)
    await agents

    if (list.error as? VisorError)?.signedOut == true { app.forgetLinked(member) }

    return LinkedRex(member: member, client: client, list: list)
  }
}
