import Foundation
import Observation
import VisorKit

struct MacRexMachine: Identifiable, Equatable {
  let member: LinkMember?
  let name: String
  let sessions: [RexSessions.Session]

  var id: String { member?.url ?? "shown" }
}

@Observable
final class MacRexMachines {
  static let shared = MacRexMachines()

  private(set) var machines: [MacRexMachine] = []
  private(set) var loading = false
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private var origin: URL?

  static func asked(_ app: AppModel) -> [String] {
    [app.client?.server.origin.absoluteString].compactMap(\.self) + (app.group.link?.members.map(\.url) ?? [])
  }

  static func shownName(_ app: AppModel) -> String {
    if let viewing = app.viewing { return viewing.name }

    return "This Mac"
  }

  static func machineName(for machineURL: String?, app: AppModel) -> String {
    guard let machineURL else { return shownName(app) }

    if let member = app.group.link?.members.first(where: { $0.url == machineURL }) { return member.name }

    return URL(string: machineURL)?.host() ?? machineURL
  }

  static func resolveMember(for machineURL: String?, app: AppModel) -> LinkMember? {
    guard let machineURL else { return nil }

    if app.viewing?.url == machineURL { return nil }

    if app.viewing == nil, app.group.link?.selfURL == machineURL { return nil }

    return app.group.link?.members.first { $0.url == machineURL }
  }

  func load(_ app: AppModel) async {
    guard let client = app.client else {
      machines = []

      return
    }

    generation += 1
    let run = generation
    let origin = client.server.origin

    if self.origin != origin { machines = [] }

    self.origin = origin
    loading = true
    defer { if generation == run { loading = false } }

    let shown = await readMachine(member: nil, name: Self.shownName(app), app: app, shownOrigin: nil)

    guard generation == run, app.client?.server.origin == origin else { return }

    let others = app.group.link?.others(besides: app.viewing?.url) ?? []

    if others.isEmpty {
      machines = [shown].compactMap(\.self)

      return
    }

    var remote: [String: MacRexMachine] = [:]

    await withTaskGroup(of: (String, MacRexMachine?).self) { group in
      for member in others {
        group.addTask {
          (member.url, await self.readMachine(member: member, name: member.name, app: app, shownOrigin: origin))
        }
      }

      for await (url, machine) in group {
        if let machine { remote[url] = machine }
      }
    }

    guard generation == run, app.client?.server.origin == origin else { return }

    machines = [shown].compactMap(\.self) + others.compactMap { remote[$0.url] }
  }

  static func createSession(on machine: MacRexMachine, app: AppModel) async throws -> (session: String, window: String)?
  {
    let client = try await app.paneClient(machine.member)
    let focus = try await RexConnection.startSession(client)
    let list = app.terminals.list(for: machine.member)

    await list.load(client)

    guard let sessions = list.sessions else { return nil }

    if let focus {
      if let spot = sessions.locate(focus.block) { return (spot.session.id, spot.window.id) }

      if let session = sessions.sessions.first(where: { $0.id == focus.session }),
        let window = session.active ?? session.windows.first?.id
      {
        return (session.id, window)
      }
    }

    guard let last = sessions.sessions.last, let window = last.active ?? last.windows.last?.id else { return nil }

    return (last.id, window)
  }

  static func createWindow(
    in session: RexSessions.Session, on machine: MacRexMachine, app: AppModel
  ) async throws -> String? {
    let client = try await app.paneClient(machine.member)
    let before = Set(session.windows.map(\.id))
    let anchor = session.focused ?? session.windows.lazy.compactMap(\.shown).first
    let focus = try await RexConnection.act(client, session: session.id, block: anchor, .command(.newTab))
    let list = app.terminals.list(for: machine.member)

    await list.load(client)

    guard let sessions = list.sessions else { return nil }

    if let focus, let spot = sessions.locate(focus.block) { return spot.window.id }

    guard let updated = sessions.sessions.first(where: { $0.id == session.id }) else { return nil }

    return updated.windows.last { !before.contains($0.id) }?.id ?? updated.active ?? updated.windows.last?.id
  }

  private func readMachine(
    member: LinkMember?, name: String, app: AppModel, shownOrigin: URL?
  ) async -> MacRexMachine? {
    if let member, app.group.now(on: member)?.error != nil { return nil }

    guard let client = try? await app.paneClient(member) else { return nil }

    if let shownOrigin, client.server.origin == shownOrigin { return nil }

    let list = app.terminals.list(for: member)

    await list.load(client)

    if let member, (list.error as? VisorError)?.signedOut == true { app.forgetLinked(member) }

    guard let sessions = list.sessions, sessions.available else { return nil }

    return MacRexMachine(member: member, name: name, sessions: sessions.sessions)
  }
}
