import Foundation
import Observation
import VisorKit

/// The owner's linked group, as the Visor shown reports it: its members, what each other one has on
/// now, and the sessions this phone opened on them.
@Observable
final class LinkedGroup {
  private(set) var link: LinkView?
  private(set) var now: [LinkedNow] = []
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var sessions: [String: VisorClient] = [:]
  @ObservationIgnored private var poll: Task<Void, Never>?

  /// Reads the group and what's on now every 15 seconds, as the web does, from the Visor shown.
  func follow(_ client: VisorClient) {
    poll?.cancel()
    self.client = client
    now = []
    poll = Task { [weak self] in
      while !Task.isCancelled {
        await self?.load()
        try? await Task.sleep(for: .seconds(15))
      }
    }
  }

  /// Forgets the group and every session on it, for whoever signs in next.
  func forget() {
    poll?.cancel()
    client = nil
    link = nil
    now = []
    sessions = [:]
  }

  func load() async {
    guard let client else { return }

    if let view = try? await client.get("/api/link", as: LinkView.self) { link = view }

    guard link?.linked == true else {
      now = []

      return
    }

    if let read = try? await client.get("/api/link/now", as: [LinkedNow].self) { now = read }
  }

  /// What a linked instance has on now, and whether it answered.
  func now(on instance: LinkMember) -> LinkedNow? { now.first { $0.instance.url == instance.url } }

  /// The member a link from the group points at, by its host and port.
  func member(at url: URL) -> LinkMember? {
    let port = { (url: URL) in url.port ?? (url.scheme == "http" ? 80 : 443) }

    return link?.others.first {
      URL(string: $0.url).map { $0.host() == url.host() && port($0) == port(url) } ?? false
    }
  }

  /// A session on a linked instance: this phone's own Visor asks it for a one-time sign-in, which the
  /// phone redeems there for its own cookie, as the web does when it switches instance.
  func session(on instance: LinkMember, through home: VisorClient) async throws -> VisorClient {
    if let known = sessions[instance.url] { return known }

    nonisolated struct Claim: Decodable { let url: String }

    let claim: Claim = try await home.post("/api/link/sign-in", ["url": instance.url, "next": "/"])

    guard let address = URL(string: claim.url),
      let origin = Server.parse(instance.url, authority: home.server.authority)
    else { throw VisorError(status: 502, message: "\(instance.name) gave an address the app can't read.") }

    let cookie = try await VisorClient(server: origin, cookie: nil).redeem(address)
    let linked = VisorClient(server: origin, cookie: cookie)

    sessions[instance.url] = linked

    return linked
  }

  /// Keeps a session for an instance, like the tours' stand-in for the demo's linked member.
  func keep(_ session: VisorClient, for instance: LinkMember) { sessions[instance.url] = session }

  /// Forgets a linked session that stopped working, so the next open signs in there again.
  func forget(_ instance: LinkMember) { sessions[instance.url] = nil }

  /// Why a linked instance didn't open, in words the owner can act on.
  static func problem(_ error: any Error, instance: LinkMember) -> String {
    if let error = error as? URLError {
      switch error.code {
      case .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateHasBadDate,
        .secureConnectionFailed:
        return "This iPhone doesn't trust \(instance.name)'s certificate yet. On \(instance.name), open Settings, "
          + "Sharing, Add a phone, and install Visor's certificate."
      case .cannotFindHost, .cannotConnectToHost, .timedOut, .networkConnectionLost, .notConnectedToInternet:
        return "\(instance.name) didn't answer. It may be asleep or on another network."
      default: break
      }
    }

    return error.localizedDescription
  }
}
