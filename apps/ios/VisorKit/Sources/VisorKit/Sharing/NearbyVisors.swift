import CryptoKit
import Foundation
import Network
import Observation

/// Another Visor sharing on this network, as its Bonjour advert describes it, read as the server's
/// \`foundFrom\` in \`apps/app/src/server/sharing/browse.ts\` reads one. Nothing here is trusted: signing in
/// checks the address, and its certificate authority against \`caHash\`.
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
      let address = txt["url"], address.count <= 2048, let url = URL(string: address),
      url.scheme == "https" || url.scheme == "http", url.host() != nil
    else { return nil }

    self.id = id
    self.url = url
    name = (txt["name"] ?? service).trimmingCharacters(in: .whitespaces).prefix(40).description
    color = txt["color"].flatMap { $0.wholeMatch(of: /#[0-9a-fA-F]{6}/) != nil ? $0 : nil }
    icon = txt["icon"].flatMap { $0.wholeMatch(of: /[a-z0-9-]{1,40}/) != nil ? $0 : nil }
    caHash = txt["ca"].flatMap { $0.wholeMatch(of: /[0-9a-f]{64}/) != nil ? $0 : nil }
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
      SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() == caHash
    }

    if let match { lock.withLock { found = .authority(match) } }

    return (.cancelAuthenticationChallenge, nil)
  }
}

/// Browses for Visors sharing on this network while something shows them.
@MainActor
@Observable
public final class NearbyBrowser {
  public private(set) var found: [NearbyVisor] = []
  /// Why browsing can't go on, like Local Network access turned off for the app.
  public private(set) var problem: String?
  private var browser: NWBrowser?

  public init() {}

  public func start() {
    guard browser == nil else { return }

    let browser = NWBrowser(for: .bonjourWithTXTRecord(type: NearbyVisor.service, domain: "local."), using: .tcp)

    browser.browseResultsChangedHandler = { [weak self] results, _ in
      let found = results.compactMap { result -> NearbyVisor? in
        guard case .service(let name, _, _, _) = result.endpoint, case .bonjour(let txt) = result.metadata
        else { return nil }

        return NearbyVisor(service: name, txt: txt.dictionary)
      }

      Task { @MainActor in
        self?.found = Dictionary(found.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }).values.sorted {
          $0.name.localizedStandardCompare($1.name) == .orderedAscending
        }
      }
    }
    browser.stateUpdateHandler = { [weak self] state in
      let problem: String? =
        switch state {
        case .failed(let error), .waiting(let error):
          "Visor can't look on this network (\(error.localizedDescription)). Allow Local Network for Visor in Settings."
        default: nil
        }

      Task { @MainActor in self?.problem = problem }
    }
    browser.start(queue: .main)
    self.browser = browser
  }

  public func stop() {
    browser?.cancel()
    browser = nil
  }
}
