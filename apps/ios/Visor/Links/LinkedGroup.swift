import Foundation
import Observation
import VisorKit

@Observable
final class LinkedGroup {
  private(set) var linkRead = Resource<LinkView>()
  private(set) var nowRead = Resource<[LinkedNow]>()
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var sessions: [String: VisorClient] = [:]
  @ObservationIgnored private var links: [URL: LinkView] = [:]
  @ObservationIgnored private var poll: Task<Void, Never>?
  let backends = BackendRestarts()

  func follow(_ client: VisorClient, loaded: @escaping () async -> Void) {
    poll?.cancel()

    // Sessions made before the home's authority came trust the group's certificates without it.
    if client.server.authority != self.client?.server.authority { sessions = [:] }

    if let previous = self.client, client.server.origin != previous.server.origin {
      linkRead = Resource()
      if let known = links[client.server.origin] { linkRead.set(known) }
    }

    self.client = client
    backends.follow(client)
    nowRead = Resource()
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
    client = nil
    backends.forget()
    linkRead = Resource()
    nowRead = Resource()
    sessions = [:]
    links = [:]
  }

  var link: LinkView? { linkRead.value }

  var hosts: Set<String> { Set(link?.members.compactMap { URL(string: $0.url)?.host()?.lowercased() } ?? []) }

  var now: [LinkedNow] { nowRead.value ?? [] }

  func load() async {
    guard let client else { return }

    let read = linkRead

    await read.load(client) { try await $0.link() }
    if read === linkRead, let link = read.value { links[client.server.origin] = link }

    guard link?.linked == true else {
      nowRead = Resource()

      return
    }

    await nowRead.load(client) { try await $0.linkedNow() }
  }

  func now(on instance: LinkMember) -> LinkedNow? { now.first { $0.instance.url == instance.url } }

  func session(on instance: LinkMember, through home: VisorClient) async throws -> VisorClient {
    if let known = sessions[instance.url] { return known }

    guard let address = try await home.linkSignIn(to: instance),
      let origin = Server.parse(instance.url, authority: home.server.authority)
    else { throw VisorError(status: 502, message: "\(instance.name) gave an address the app can't read.") }

    let cookie = try await VisorClient(server: origin, cookie: nil).redeem(address)
    let linked = VisorClient(server: origin, cookie: cookie, serverFailed: ErrorReporting.serverFailed)

    sessions[instance.url] = linked

    return linked
  }

  func keep(_ session: VisorClient, for instance: LinkMember) { sessions[instance.url] = session }

  func forget(_ instance: LinkMember) { sessions[instance.url] = nil }

  static func problem(_ error: any Error, instance: LinkMember) -> String {
    if (error as? VisorError)?.kind == .untrusted {
      return "This iPhone doesn't trust \(instance.name)'s certificate yet. On \(instance.name), open Settings, "
        + "Sharing, Add a phone, and install Visor's certificate."
    }

    return error.localizedDescription
  }
}
