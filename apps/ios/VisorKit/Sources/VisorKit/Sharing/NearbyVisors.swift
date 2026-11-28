import CryptoKit
import Foundation
import Network
import Observation
import dnssd

/// Another Visor sharing on this network, as its Bonjour advert describes it (`foundFrom` in
/// `packages/shared/src/sharing-adverts.ts`). Nothing here is trusted: signing in checks the
/// address and the CA against `caHash`.
public struct NearbyVisor: Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let url: URL
  public let color: String?
  public let icon: String?
  /// Its certificate authority's SHA-256, as hex.
  public let caHash: String?

  /// The DNS-SD service Visors advertise.
  public static var service: String { Contract.shared.visorService }

  public init?(service: String, txt: [String: String]) {
    guard
      let id = txt["id"], id.wholeMatch(of: /[0-9a-f]{16}/) != nil, txt["v"] != nil,
      let address = txt["url"], address.utf16.count <= 2048, let url = URL(string: address),
      let host = url.host(), Self.ownAddress(address, host: host, port: url.port)
    else { return nil }

    self.id = id
    self.url = url
    name =
      txt["name"].flatMap(Self.validName) ?? String(service.utf16.prefix(40)).flatMap {
        Self.validName($0.trimmingCharacters(in: .whitespacesAndNewlines))
      } ?? host
    color = txt["color"].flatMap { $0.wholeMatch(of: /#[0-9a-fA-F]{6}/) != nil ? $0 : nil }
    icon = txt["icon"].flatMap { Contract.shared.instanceIcons.contains($0) ? $0 : nil }
    caHash = txt["ca"].flatMap { $0.wholeMatch(of: /[0-9a-f]{64}/) != nil ? $0 : nil }
  }

  // An HTTPS origin and nothing more, written as a browser writes one, as the server's `isOwnAddress`.
  private static func ownAddress(_ address: String, host: String, port: Int?) -> Bool {
    port != 443 && address == "https://\(host.lowercased())\(port.map { ":\($0)" } ?? "")"
  }

  // One to 40 characters with no control characters and nothing to trim, as `InstanceNameSchema` takes.
  private static func validName(_ name: String) -> String? {
    let scalars = name.unicodeScalars

    guard (1...40).contains(scalars.count), !scalars.contains(where: { $0.properties.generalCategory == .control }),
      name.trimmingCharacters(in: .whitespacesAndNewlines) == name
    else { return nil }

    return name
  }

  /// What the phone needs to trust it: nothing when its certificate is one iOS already trusts, else
  /// its own certificate authority, taken from the TLS handshake and kept only when its SHA-256 is
  /// the one the advert named.
  public func authority() async throws -> Data? {
    let probe = AuthorityProbe(caHash: caHash)
    let session = URLSession(configuration: .ephemeral, delegate: probe, delegateQueue: nil)

    defer { session.finishTasksAndInvalidate() }

    _ = try? await session.data(from: url.appending(path: "api/session"))

    switch probe.outcome {
    case .trusted: return nil
    case .authority(let data): return data
    case nil:
      throw VisorError(
        status: 0, message: "\(name) didn't show the certificate it advertises. Scan the code from Add a phone on it.")
    }
  }
}

private final class AuthorityProbe: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  enum Outcome {
    case trusted
    case authority(Data)
  }

  let caHash: String?
  private let lock = NSLock()
  private var found: Outcome?

  var outcome: Outcome? { lock.withLock { found } }

  init(caHash: String?) { self.caHash = caHash }

  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge
  ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    guard
      challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
      let trust = challenge.protectionSpace.serverTrust
    else { return (.performDefaultHandling, nil) }

    if SecTrustEvaluateWithError(trust, nil) {
      lock.withLock { found = .trusted }

      return (.cancelAuthenticationChallenge, nil)
    }

    let chain = (SecTrustCopyCertificateChain(trust) as? [SecCertificate]) ?? []
    let match = chain.map { SecCertificateCopyData($0) as Data }.first { data in
      SHA256.hash(data: data).hex == caHash
    }

    if let match { lock.withLock { found = .authority(match) } }

    return (.cancelAuthenticationChallenge, nil)
  }
}

extension NearbyVisor {
  /// The adverts by id, sorted by name. Any advert can claim any id, so two that differ under one id
  /// are a conflict to show rather than one to pick.
  public static func grouped(_ adverts: [NearbyVisor]) -> (visors: [NearbyVisor], conflicts: [[NearbyVisor]]) {
    let byName = { (one: NearbyVisor, other: NearbyVisor) in
      one.name.localizedStandardCompare(other.name) == .orderedAscending
    }
    let claims = Dictionary(grouping: Set(adverts), by: \.id).values.map { $0.sorted(by: byName) }

    return (
      claims.filter { $0.count == 1 }.flatMap(\.self).sorted(by: byName),
      claims.filter { $0.count > 1 }.sorted { byName($0[0], $1[0]) }
    )
  }
}

/// Why a browse for nearby Visors stopped.
enum BrowseTrouble: Equatable {
  /// The connection to mDNSResponder died, as iOS does to an app left in the background. A new
  /// browser gets a new one.
  case defunct
  /// Local Network access is off for the app.
  case denied
  case failed(String)

  init(_ error: NWError) {
    switch error {
    case .dns(let code) where code == kDNSServiceErr_DefunctConnection: self = .defunct
    case .dns(let code) where code == kDNSServiceErr_PolicyDenied || code == kDNSServiceErr_NoAuth: self = .denied
    default: self = .failed(error.localizedDescription)
    }
  }

  var problem: String {
    switch self {
    case .denied: "Visor can't look on this network. Allow Local Network for Visor in Settings."
    case .defunct: "Visor lost its connection to this network's Bonjour."
    case .failed(let description): "Visor can't look on this network (\(description))."
    }
  }
}

/// Browses for Visors sharing on this network while something shows them.
@MainActor
@Observable
public final class NearbyBrowser {
  public private(set) var found: [NearbyVisor] = []
  /// Adverts that claim one id with different addresses or certificates, which only one can own.
  public private(set) var conflicts: [[NearbyVisor]] = []
  /// Why browsing can't go on, like Local Network access turned off for the app.
  public private(set) var problem: String?
  private var browser: NWBrowser?
  /// Whether the browser has stopped short, so waking looks again.
  private var stuck = false
  /// Whether this browser replaced one whose connection died, so one that dies too waits for a wake
  /// rather than starting over and over.
  private var recovering = false

  public init() {}

  public func start() {
    guard browser == nil else { return }

    let browser = NWBrowser(for: .bonjourWithTXTRecord(type: NearbyVisor.service, domain: "local."), using: .tcp)
    let id = ObjectIdentifier(browser)

    browser.browseResultsChangedHandler = { [weak self] results, _ in
      let found = results.compactMap { result -> NearbyVisor? in
        guard case .service(let name, _, _, _) = result.endpoint, case .bonjour(let txt) = result.metadata
        else { return nil }

        return NearbyVisor(service: name, txt: txt.dictionary)
      }

      let grouped = NearbyVisor.grouped(found)

      Task { @MainActor in
        guard let self, self.browsing(id) else { return }

        self.found = grouped.visors
        self.conflicts = grouped.conflicts
      }
    }
    browser.stateUpdateHandler = { [weak self] state in
      Task { @MainActor in
        guard let self, self.browsing(id) else { return }

        self.changed(state)
      }
    }
    browser.start(queue: .main)
    self.browser = browser
  }

  /// Looks again on coming back to the app when the browser had stopped short, as after Local
  /// Network access is turned on in Settings.
  public func wake() {
    guard browser != nil, stuck else { return }

    recovering = false
    restart()
  }

  public func stop() {
    browser?.cancel()
    browser = nil
    stuck = false
    recovering = false
    problem = nil
  }

  private func browsing(_ id: ObjectIdentifier) -> Bool { browser.map(ObjectIdentifier.init) == id }

  private func restart() {
    browser?.cancel()
    browser = nil
    start()
  }

  private func changed(_ state: NWBrowser.State) {
    switch state {
    case .ready:
      stuck = false
      recovering = false
      problem = nil
    case .failed(let error), .waiting(let error):
      let trouble = BrowseTrouble(error)

      if trouble == .defunct, !recovering {
        recovering = true

        return restart()
      }

      stuck = true
      problem = trouble.problem
    default: break
    }
  }
}
