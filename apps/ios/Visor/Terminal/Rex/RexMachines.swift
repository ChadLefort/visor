import Foundation
import OSLog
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

  var followable: (list: RexList, client: VisorClient)? {
    guard problem == nil, let list, let client else { return nil }

    return (list, client)
  }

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
  private static let log = Log.terminal

  private(set) var shown: RexMachine?
  @ObservationIgnored private var asked = 0

  func machines(_ app: AppModel) -> [RexMachine] {
    [shown].compactMap(\.self)
      + app.terminals.linkedRex.hosts(seenFrom: app.client?.server.origin).compactMap(\.machine)
  }

  func hosts(_ app: AppModel, order: String) -> [RexHost] {
    let link = app.group.link
    let shown = link.flatMap { link in app.viewing ?? link.members.first { $0.url == link.selfURL } }
    let shownID = shown?.url ?? TerminalsView.shownList
    let others = app.terminals.linkedRex.hosts(seenFrom: app.client?.server.origin).filter { $0.id != shownID }

    return RexOrder.sorted(
      [.shown(shown)] + others.map(RexHost.linked), by: order.split(separator: "\n").map(String.init), id: \.id)
  }

  private static func shownName(_ app: AppModel) -> String {
    let link = app.group.link

    return app.viewing?.name ?? link?.members.first { $0.url == link?.selfURL }?.name ?? "This Visor"
  }

  func load(_ app: AppModel) async {
    guard let client = app.client else {
      shown = nil

      return
    }

    async let others: Void = loadOthers(app)

    await app.terminals.rex.load(client)

    shown = app.terminals.rex.sessions.flatMap { rex in
      rex.available ? RexMachine(member: nil, name: Self.shownName(app), sessions: rex.sessions) : nil
    }

    await others
  }

  func loadOthers(_ app: AppModel) async {
    guard let client = app.client, let link = app.group.link else { return }

    asked += 1

    let ask = asked
    let origin = client.server.origin
    let members = link.others(besides: app.viewing?.url)
    var found: [String: LinkedRex] = [:]
    var skipped: Set<String> = []

    func publish() {
      let last = app.terminals.linkedRex.hosts(seenFrom: origin)
      let hosts = members.compactMap { member in
        skipped.contains(member.url) ? nil : Self.latest(found[member.url], last: last.first { $0.id == member.url })
      }

      app.terminals.linkedRex.keep(hosts, seenFrom: origin)
    }

    publish()

    await withTaskGroup(of: (String, LinkedRex?).self) { reads in
      for member in members {
        reads.addTask { (member.url, await Self.read(member, app: app, besides: client)) }
      }

      for await (url, host) in reads {
        guard ask == asked, !Task.isCancelled, app.client?.server.origin == origin else { continue }

        if let host { found[url] = host } else { skipped.insert(url) }
        publish()
      }
    }
  }

  private static func latest(_ fresh: LinkedRex?, last: LinkedRex?) -> LinkedRex? {
    guard let fresh else { return last }
    guard fresh.list == nil, var last else { return fresh }

    last.problem = fresh.problem

    return last
  }

  private static func read(
    _ member: LinkMember, app: AppModel, besides shown: VisorClient
  ) async -> LinkedRex? {
    if let problem = app.group.now(on: member)?.error {
      log.notice("Linked Rex skipped for \(member.name, privacy: .public): \(problem, privacy: .public)")

      return LinkedRex(member: member, problem: problem)
    }

    let client: VisorClient

    do {
      client = try await app.paneClient(member)
    } catch {
      let problem = LinkedGroup.problem(error, instance: member)

      log.notice("Linked Rex sign-in failed for \(member.name, privacy: .public): \(problem, privacy: .public)")

      return LinkedRex(member: member, problem: problem)
    }

    guard client.server.origin != shown.server.origin else {
      log.notice(
        "Skipped linked Rex member \(member.name, privacy: .public) matching shown host \(shown.server.origin.absoluteString, privacy: .public)"
      )

      return nil
    }

    let list = app.terminals.linkedRex.list(for: member)

    Task { await app.terminals.agents.load(client) }
    await list.load(client)

    if let error = list.error {
      log.notice(
        "Linked Rex sessions failed for \(member.name, privacy: .public): \(String(describing: error), privacy: .public)"
      )
    }

    if (list.error as? VisorError)?.signedOut == true { app.forgetLinked(member) }

    return LinkedRex(member: member, client: client, list: list)
  }
}
