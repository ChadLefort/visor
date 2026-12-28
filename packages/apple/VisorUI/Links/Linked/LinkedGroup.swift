import Foundation
import Observation
import VisorKit

@Observable
final class LinkedGroup {
  private(set) var linkRead = Resource<LinkView>()
  private(set) var nowRead = Resource<[LinkedNow]>()
  private(set) var members: [LinkMember] = []
  private var quieted: Set<String> = []
  private var seenAt: [String: Date] = [:]
  private static let quietAfter: Duration = .seconds(30)
  @ObservationIgnored private var unreached = false
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var sessions: [String: VisorClient] = [:]
  @ObservationIgnored private var pendingSessions: [String: Task<VisorClient, any Error>] = [:]
  @ObservationIgnored private var sessionEpoch = 0
  @ObservationIgnored private var links: [URL: LinkView] = [:]
  @ObservationIgnored private var nowByOrigin: [URL: [LinkedNow]] = [:]
  @ObservationIgnored private var asking: Task<Void, Never>?
  @ObservationIgnored private var wanted: LinkNotice?
  @ObservationIgnored private var loaded: () async -> Void = {}
  @ObservationIgnored private var quieting: [String: Task<Void, Never>] = [:]
  let backends = BackendRestarts()
  let updates = GroupUpdates()

  func follow(_ client: VisorClient, loaded: @escaping () async -> Void) {
    stopAsking()

    // Sessions made before the home's authority came trust the group's certificates without it.
    if client.server.authority != self.client?.server.authority {
      sessionEpoch += 1
      sessions = [:]
      for task in pendingSessions.values { task.cancel() }
      pendingSessions = [:]
    }

    if let previous = self.client, client.server.origin != previous.server.origin {
      if let currentNow = nowRead.value { nowByOrigin[previous.server.origin] = currentNow }

      linkRead = Resource()
      if let known = links[client.server.origin] { linkRead.set(known) }
    }

    self.client = client
    backends.follow(client)
    updates.follow(client)
    nowRead = Resource()
    if let knownNow = nowByOrigin[client.server.origin] { nowRead.set(knownNow) }
    hearAll()
    self.loaded = loaded
    heard(.group)
  }

  func heard(_ notice: LinkNotice) {
    if wanted != .group { wanted = notice }

    guard asking == nil else { return }

    asking = Task { [weak self] in
      while let self, let next = wanted, !Task.isCancelled {
        wanted = nil

        switch next {
        case .group:
          await load()

          if !Task.isCancelled { await loaded() }
        case .now: await loadNow()
        }
      }

      if !Task.isCancelled { self?.asking = nil }
    }
  }

  private func stopAsking() {
    asking?.cancel()
    asking = nil
    wanted = nil
  }

  func forget() {
    stopAsking()
    loaded = {}
    sessionEpoch += 1
    for task in pendingSessions.values { task.cancel() }
    pendingSessions = [:]
    client = nil
    backends.forget()
    updates.forget()
    linkRead = Resource()
    nowRead = Resource()
    members = []
    hearAll()
    seenAt = [:]
    sessions = [:]
    links = [:]
    nowByOrigin = [:]
  }

  var link: LinkView? { linkRead.value }

  var hosts: Set<String> { Set(link?.members.compactMap { URL(string: $0.url)?.host()?.lowercased() } ?? []) }

  var now: [LinkedNow] { nowRead.value ?? [] }

  func load() async {
    guard let client else { return }

    let read = linkRead

    await read.load(client) { try await $0.link() }
    guard read === linkRead, self.client === client else { return }

    if let link = read.value {
      links[client.server.origin] = link
      InstanceNames().keep(link, from: client.server)
      members = link.linked ? link.members : []
    }

    guard link?.linked == true else {
      nowRead = Resource()
      hearAll()

      return
    }

    await loadNow()
  }

  private func loadNow() async {
    guard let client, link?.linked == true else { return }

    let now = nowRead
    let last = now.value ?? []
    var answered: [LinkedNow]?

    await now.load(client) { client in
      let read = try await client.linkedNow()
      answered = read

      return read
    }

    guard now === nowRead, self.client === client else { return }

    if let answered {
      nowByOrigin[client.server.origin] = answered
      hear(answered, after: last)
    } else if now.problem != nil, !unreached {
      unreached = true
      see(last)
    }
  }

  func quiet(_ now: LinkedNow) -> Bool {
    now.error != nil && quieted.contains(now.instance.url)
  }

  private func hear(_ answered: [LinkedNow], after last: [LinkedNow]) {
    let away = Set(answered.filter { $0.error != nil }.map(\.instance.url))

    see(answered)
    if !unreached { see(last.filter { away.contains($0.instance.url) }) }
    unreached = false

    for url in quieting.keys where !away.contains(url) { quieting.removeValue(forKey: url)?.cancel() }
    quieted.formIntersection(away)

    for url in away where quieting[url] == nil {
      quieting[url] = Task { [weak self] in
        do { try await Task.sleep(for: Self.quietAfter) } catch { return }

        self?.quieted.insert(url)
      }
    }
  }

  private func see(_ entries: [LinkedNow]) {
    for entry in entries where entry.error == nil { seenAt[entry.instance.url] = .now }
  }

  private func hearAll() {
    for task in quieting.values { task.cancel() }
    quieting = [:]
    quieted = []
    unreached = false
  }

  func now(on instance: LinkMember) -> LinkedNow? { now.first { $0.instance.url == instance.url } }

  func lastSeen(on instance: LinkMember) -> Date? { seenAt[instance.url] }

  func session(on instance: LinkMember, through home: VisorClient) async throws -> VisorClient {
    if let known = sessions[instance.url] { return known }

    if let inFlight = pendingSessions[instance.url] { return try await inFlight.value }

    let task = Task<VisorClient, any Error> {
      guard let address = try await home.linkSignIn(to: instance),
        let origin = Server.parse(instance.url, authority: home.server.authority)
      else { throw VisorError(status: 502, message: "\(instance.name) gave an address the app can't read.") }

      let cookie = try await VisorClient(server: origin, cookie: nil).redeem(address)

      return VisorClient(server: origin, cookie: cookie, serverFailed: ErrorReporting.serverFailed)
    }

    let epoch = sessionEpoch

    pendingSessions[instance.url] = task

    do {
      let linked = try await task.value

      if sessionEpoch == epoch {
        pendingSessions[instance.url] = nil
        sessions[instance.url] = linked
      }

      return linked
    } catch {
      if sessionEpoch == epoch { pendingSessions[instance.url] = nil }

      throw error
    }
  }

  func keep(_ session: VisorClient, for instance: LinkMember) { sessions[instance.url] = session }

  func forget(_ instance: LinkMember) {
    sessionEpoch += 1
    pendingSessions[instance.url]?.cancel()
    pendingSessions[instance.url] = nil
    sessions[instance.url] = nil
  }

  static func problem(_ error: any Error, instance: LinkMember) -> String {
    if (error as? VisorError)?.kind == .untrusted {
      return untrusted(instance.name)
    }

    return error.localizedDescription
  }
}
