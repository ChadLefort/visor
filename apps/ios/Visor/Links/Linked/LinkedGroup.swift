import Foundation
import Observation
import VisorKit

@Observable
final class LinkedGroup {
  private(set) var linkRead = Resource<LinkView>()
  private(set) var nowRead = Resource<[LinkedNow]>()
  private(set) var members: [LinkMember] = []
  private var misses: [String: Int] = [:]
  private var seenAt: [String: Date] = [:]
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var sessions: [String: VisorClient] = [:]
  @ObservationIgnored private var pendingSessions: [String: Task<VisorClient, any Error>] = [:]
  @ObservationIgnored private var sessionEpoch = 0
  @ObservationIgnored private var links: [URL: LinkView] = [:]
  @ObservationIgnored private var nowByOrigin: [URL: [LinkedNow]] = [:]
  @ObservationIgnored private var poll: Task<Void, Never>?
  let backends = BackendRestarts()

  func follow(_ client: VisorClient, loaded: @escaping () async -> Void) {
    poll?.cancel()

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
    nowRead = Resource()
    if let knownNow = nowByOrigin[client.server.origin] { nowRead.set(knownNow) }
    misses = [:]
    poll = Task { [weak self] in
      while !Task.isCancelled {
        await self?.load()
        await loaded()

        do { try await Task.sleep(for: .seconds(15)) } catch { return }
      }
    }
  }

  func forget() {
    poll?.cancel()
    sessionEpoch += 1
    for task in pendingSessions.values { task.cancel() }
    pendingSessions = [:]
    client = nil
    backends.forget()
    linkRead = Resource()
    nowRead = Resource()
    members = []
    misses = [:]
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
      members = link.linked ? link.members : []
    }

    guard link?.linked == true else {
      nowRead = Resource()
      misses = [:]

      return
    }

    let now = nowRead
    var answered: [LinkedNow]?

    await now.load(client) { client in
      let read = try await client.linkedNow()
      answered = read

      return read
    }
    if now === nowRead, self.client === client, let answered {
      nowByOrigin[client.server.origin] = answered
      count(answered)
    }
  }

  static let quietAfterMisses = 3

  func quiet(_ now: LinkedNow) -> Bool {
    now.error != nil && misses[now.instance.url, default: 0] >= Self.quietAfterMisses
  }

  private func count(_ answered: [LinkedNow]) {
    let at = Date.now

    for entry in answered where entry.error == nil { seenAt[entry.instance.url] = at }

    misses = answered.filter { $0.error != nil }.reduce(into: [:]) { counted, now in
      counted[now.instance.url] = misses[now.instance.url, default: 0] + 1
    }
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
