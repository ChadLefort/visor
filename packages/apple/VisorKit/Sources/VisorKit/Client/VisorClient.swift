import CryptoKit
import Foundation

public struct VisorError: LocalizedError, Sendable, Equatable {
  public let status: Int
  public let message: String
  public let kind: Kind
  public let code: String?

  public init(status: Int, message: String, kind: Kind = .server, code: String? = nil) {
    self.status = status
    self.message = message
    self.kind = kind
    self.code = code
  }

  public var errorDescription: String? { message }
  public var signedOut: Bool { status == 401 }

  public var vmStopped: Bool { code == Contract.shared.vms.stoppedCode }

  public var refused: Bool { vmStopped || (400..<500).contains(status) && ![408, 429].contains(status) }

  public static let serverOutdated = VisorError(
    status: 0, message: "This Visor is older than the app. Update your Visor, then open the app again.")
}

public struct SessionCookie: Codable, Sendable, Hashable {
  public let name: String
  public let value: String

  public init(name: String, value: String) {
    self.name = name
    self.value = value
  }
}

public struct Server: Codable, Sendable, Hashable {
  public let origin: URL
  /// The Visor CA's certificate, DER, from pairing. Linked instances share it and their leaves renew,
  /// so the app trusts the CA rather than one leaf.
  public let authority: Data?

  public init(origin: URL, authority: Data? = nil) {
    self.origin = origin
    self.authority = authority
  }

  public static func parse(_ text: String, authority: Data? = nil) -> Server? {
    read(text, authority: authority).flatMap { $0.staysPrivate ? $0 : nil }
  }

  #if DEBUG
    /// Reads the address a demo-mode launch names, which may also be plain HTTP to this network, as
    /// a phone reaching the bench's demo on a Mac needs. The demo holds only fixture data.
    public static func parseDemo(_ text: String) -> Server? {
      read(text, authority: nil).flatMap { server in
        server.staysPrivate || SiteLoadFailure.isLocal(server.origin.host() ?? "") ? server : nil
      }
    }
  #endif

  private static func read(_ text: String, authority: Data?) -> Server? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let withScheme = trimmed.contains("://") ? trimmed : "https://\(trimmed)"

    guard
      var parts = URLComponents(string: withScheme),
      let scheme = parts.scheme, ["http", "https"].contains(scheme), parts.host?.isEmpty == false
    else { return nil }

    parts.path = ""
    parts.query = nil
    parts.fragment = nil

    return parts.url.map { Server(origin: $0, authority: authority) }
  }

  public var isLoopback: Bool {
    origin.scheme == "http" && Contract.shared.loopbackHosts.contains(origin.host()?.lowercased() ?? "")
  }

  public var staysPrivate: Bool {
    origin.scheme == "https" || isLoopback
  }
}

public final class VisorClient: Sendable {
  public let server: Server
  public let cookie: SessionCookie?
  let session: URLSession
  /// Separate session without `session`'s 120s resource timeout; each stream's own watchdog ends quiet ones.
  let streams: URLSession

  /// Hears each answer that was a server failure, with its status and the part of Visor it was
  /// for, like `tickets`, never the path or what came back.
  public typealias ServerFailed = @Sendable (_ status: Int, _ area: String) -> Void

  let serverFailed: ServerFailed?

  static let encoder = JSONEncoder()
  static let decoder = JSONDecoder()

  public init(
    server: Server, cookie: SessionCookie?, configuration: URLSessionConfiguration = .default,
    serverFailed: ServerFailed? = nil
  ) {
    self.server = server
    self.cookie = cookie
    self.serverFailed = serverFailed

    // Off the network, a request fails at once and says so, rather than waiting for one. The app
    // reads again when the network comes back.
    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    configuration.timeoutIntervalForRequest = 30
    configuration.waitsForConnectivity = false
    configuration.urlCache = configuration.urlCache.map(AnswerCache.init)

    let streaming = (configuration.copy() as? URLSessionConfiguration) ?? .default
    let trust = TrustDelegate(authority: server.authority, host: server.origin.host())

    streaming.urlCache = nil
    // oxlint-disable-next-line visor/comments -- URLSession's default is six connections a host over HTTP/1.1
    // A live stream holds its connection for good, so a seventh would wait forever.
    streaming.httpMaximumConnectionsPerHost = 256

    // Long enough for a picture or a voice answer over a slow mobile network.
    configuration.timeoutIntervalForResource = 120
    session = URLSession(configuration: configuration, delegate: trust, delegateQueue: nil)
    streams = URLSession(configuration: streaming, delegate: trust, delegateQueue: nil)
  }

  deinit {
    session.finishTasksAndInvalidate()
    streams.finishTasksAndInvalidate()
  }

  public var host: String { server.origin.host() ?? server.origin.absoluteString }

  public func webCookie(for url: URL) -> HTTPCookie? {
    guard let cookie, let host = url.host() else { return nil }

    return HTTPCookie(properties: [
      .name: cookie.name, .value: cookie.value, .domain: host, .path: "/",
      .secure: url.scheme == "https" ? "TRUE" : "FALSE", HTTPCookiePropertyKey("HttpOnly"): "TRUE",
    ])
  }

  func reaching<T>(_ host: String? = nil, _ work: () async throws -> T) async throws -> T {
    do {
      return try await work()
    } catch {
      throw VisorError.reaching(host ?? self.host, failed: error) ?? CancellationError()
    }
  }

  /// A request to a path on this Visor. One that would leave it, by an absolute address or a `.` or
  /// `..` segment, which the server's URL parser would follow even escaped, never carries the cookie.
  func request(
    _ path: String, method: String = "GET", body: Data? = nil, headers: [String: String] = [:],
    extraCookies: [SessionCookie] = [], timeout: TimeInterval? = nil
  ) throws -> URLRequest {
    let segments = path.prefix { $0 != "?" && $0 != "#" }.split(separator: "/", omittingEmptySubsequences: false)

    guard
      !segments.contains(where: { [".", ".."].contains($0.removingPercentEncoding ?? String($0)) }),
      let url = URL(string: path, relativeTo: server.origin)?.absoluteURL, url.sameOrigin(as: server.origin)
    else { throw URLError(.badURL) }

    var request = URLRequest(url: url)

    request.httpMethod = method
    request.httpBody = body
    if let timeout { request.timeoutInterval = timeout }

    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }

    let sentCookies = [cookie].compactMap { $0 } + extraCookies

    if !sentCookies.isEmpty {
      let header = sentCookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")

      request.setValue(header, forHTTPHeaderField: "Cookie")
    }

    // The server refuses a write without the origin it serves, as a browser would send.
    if method != "GET" {
      request.setValue(originHeader, forHTTPHeaderField: "Origin")
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }

    return request
  }

  var originHeader: String {
    guard var parts = URLComponents(url: server.origin, resolvingAgainstBaseURL: false) else {
      return server.origin.absoluteString
    }

    parts.path = ""

    return parts.string ?? server.origin.absoluteString
  }

  @discardableResult
  func data(for request: URLRequest, longRunning: Bool = false) async throws -> (Data, HTTPURLResponse) {
    let started = ContinuousClock.now
    let method = request.httpMethod ?? "GET"
    let path = Log.safePath(request.url)
    let activeSession = longRunning ? streams : session
    let data: Data
    let response: URLResponse

    do {
      (data, response) = try await reaching { try await activeSession.data(for: request) }
    } catch {
      let ms = Int(started.duration(to: .now).timeInterval * 1000)

      if let visor = error as? VisorError, visor.kind == .offline {
        Log.network.info("\(method, privacy: .public) \(path, privacy: .public) offline \(ms)ms")
      } else {
        Diagnostics.recordError(
          error, category: .network, area: Log.area(forPath: path),
          context: "\(method) \(path) \(ms)ms")
      }

      throw error
    }

    let (body, http) = try checked(data, response, method: method, path: path, started: started)
    let ms = Int(started.duration(to: .now).timeInterval * 1000)

    Log.network.debug(
      "\(method, privacy: .public) \(path, privacy: .public) \(http.statusCode) \(ms)ms \(body.count)B")

    return (body, http)
  }

  func checked(
    _ data: Data, _ response: URLResponse, method: String = "GET", path: String? = nil,
    started: ContinuousClock.Instant? = nil
  ) throws -> (Data, HTTPURLResponse) {
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }

    let route = path ?? Log.safePath(http.url)

    guard (200..<300).contains(http.statusCode) else {
      let area = Log.area(forPath: route)
      let ms = started.map { Int($0.duration(to: .now).timeInterval * 1000) } ?? 0

      if http.statusCode >= 500 {
        Log.network.error(
          "\(method, privacy: .public) \(route, privacy: .public) failed \(http.statusCode) \(ms)ms")
        serverFailed?(http.statusCode, area)
      } else if http.statusCode != 401 {
        Diagnostics.recordFailure(
          category: .network, area: area, kind: "VisorError.server(\(http.statusCode))", code: http.statusCode,
          message: "\(method) \(route) \(http.statusCode) \(ms)ms")
      } else {
        Log.network.info("\(method, privacy: .public) \(route, privacy: .public) 401 \(ms)ms")
      }

      let refusal = try? Self.decoder.decode([String: JSONValue].self, from: data)

      throw VisorError.answered(
        http.statusCode, message: refusal?["error"]?.string, code: refusal?["code"]?.string, host: host)
    }

    return (data, http)
  }

  private func decode<T: Decodable>(_ type: T.Type, from data: Data, path: String) throws -> T {
    do {
      return try Self.decoder.decode(type, from: data)
    } catch {
      Diagnostics.recordError(
        error, category: .network, area: Log.area(forPath: path),
        context: "decode \(Log.safePath(path))")
      throw error
    }
  }

  public func get<T: Decodable>(
    _ path: String, headers: [String: String] = [:], as type: T.Type = T.self
  ) async throws -> T {
    try decode(type, from: await data(for: request(path, headers: headers)).0, path: path)
  }

  public func post<T: Decodable>(
    _ path: String, _ body: some Encodable = [String: String](), as type: T.Type = T.self,
    timeout: TimeInterval? = nil
  ) async throws -> T {
    let (data, _) = try await data(
      for: request(path, method: "POST", body: try Self.encoder.encode(body), timeout: timeout),
      longRunning: timeout != nil)

    return try decode(type, from: data.isEmpty ? Data("null".utf8) : data, path: path)
  }

  public func put<T: Decodable>(
    _ path: String, _ body: some Encodable, as type: T.Type = T.self
  ) async throws -> T {
    let (data, _) = try await data(
      for: request(path, method: "PUT", body: try Self.encoder.encode(body)))

    return try decode(type, from: data, path: path)
  }

  public func download(_ path: String) async throws -> Data {
    try await data(for: request(path)).0
  }

  public func post<T: Decodable>(
    _ path: String, bodyFile: URL, contentType: String = "application/octet-stream", as type: T.Type = T.self
  ) async throws -> T {
    var request = try request(path, method: "POST")

    request.setValue(contentType, forHTTPHeaderField: "Content-Type")
    let started = ContinuousClock.now
    let (data, response) = try await reaching { try await session.upload(for: request, fromFile: bodyFile) }
    let (body, _) = try checked(data, response, method: "POST", path: Log.safePath(path), started: started)

    return try decode(type, from: body, path: path)
  }

  public func delete(_ path: String) async throws {
    try await data(for: request(path, method: "DELETE"))
  }

  public func send(_ path: String, _ body: some Encodable = [String: String]()) async throws {
    try await data(for: request(path, method: "POST", body: try Self.encoder.encode(body)))
  }

  /// Redeems a linked instance's one-time sign-in link, `/api/auth/linked?claim=…`, which another
  /// instance in the group asked it for. It answers 303 with the session cookie, which this keeps
  /// rather than following the redirect. The link is a secret, so it never goes in an error.
  public func redeem(_ claim: URL) async throws -> SessionCookie {
    guard claim.sameOrigin(as: server.origin) else {
      throw VisorError(status: 400, message: "That sign-in is for another Visor.")
    }

    let (_, response) = try await reaching { try await session.data(for: URLRequest(url: claim)) }

    guard let http = response as? HTTPURLResponse, (200..<400).contains(http.statusCode) else {
      throw VisorError(
        status: (response as? HTTPURLResponse)?.statusCode ?? 0, message: "Visor didn't sign you in there.")
    }

    return try sessionCookie(http)
  }

  func cookie(endingWith suffix: String, in response: HTTPURLResponse) -> SessionCookie? {
    let fields = response.allHeaderFields.reduce(into: [String: String]()) { fields, entry in
      if let key = entry.key as? String, let value = entry.value as? String { fields[key] = value }
    }
    let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: server.origin)

    return
      cookies
      .first { $0.name.hasSuffix(suffix) && !$0.value.isEmpty }
      .map { SessionCookie(name: $0.name, value: $0.value) }
  }

  func sessionCookie(_ response: HTTPURLResponse) throws -> SessionCookie {
    guard let cookie = cookie(endingWith: Contract.shared.sessionCookieSuffix, in: response) else {
      throw VisorError(status: 401, message: "Visor didn't start a session.")
    }

    return cookie
  }

  public func events(
    _ path: String, headers: [String: String] = [:]
  ) -> AsyncThrowingStream<ServerSentEvent, any Error> {
    let request = Result {
      var request = try request(path, headers: headers)

      request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
      request.timeoutInterval = .infinity

      return request
    }
    let session = streams
    let host = host

    return AsyncThrowingStream { continuation in
      let urlRequest: URLRequest

      do {
        urlRequest = try request.get()
      } catch {
        continuation.finish(throwing: VisorError.reaching(host, failed: error) ?? CancellationError())

        return
      }

      let delegate = EventStreamTaskDelegate(host: host, continuation: continuation)
      let task = session.dataTask(with: urlRequest)

      task.delegate = delegate
      continuation.onTermination = { _ in
        delegate.cancel()
        task.cancel()
      }
      task.resume()
    }
  }
}

/// Trusts what the system trusts, and also certificates the paired Visor CA issued for this client's
/// own Visor. It follows no redirects, so a linked sign-in's 303 comes back with its cookie.
final class TrustDelegate: NSObject, URLSessionTaskDelegate, Sendable {
  let authority: Data?
  let hosts: Set<String>

  init(authority: Data?, host: String?) {
    self.authority = authority
    hosts = Set(host.map { [$0] } ?? [])
  }

  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge
  ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    ServerTrust.answer(challenge, authority: authority, for: hosts)
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> URLRequest? { nil }

  #if DEBUG
    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) { RequestTally.began(task) }
  #endif
}

public enum ServerTrust {
  public static func answer(
    _ challenge: URLAuthenticationChallenge, authority: Data?, for hosts: Set<String>
  ) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    let verdict = judge(challenge, authority: authority, for: hosts)

    return (verdict.disposition, verdict.credential)
  }

  /// The Visor CA, for a host that is Visor's own: its address, a linked instance's or a site it
  /// mirrors. Anywhere else, a CA that came from pairing could otherwise vouch for any site.
  static func anchor(_ authority: Data?, forHost host: String, in hosts: Set<String>) -> Data? {
    hosts.contains(where: { $0.lowercased() == host.lowercased() }) ? authority : nil
  }

  public struct Verdict {
    public let disposition: URLSession.AuthChallengeDisposition
    public let credential: URLCredential?
    public let note: String
    /// Whether iOS will turn the certificate down, which a web view may never report.
    public var rejected = false
  }

  public static func judge(_ challenge: URLAuthenticationChallenge, authority: Data?, for hosts: Set<String>) -> Verdict
  {
    let space = challenge.protectionSpace
    let authority = anchor(authority, forHost: space.host, in: hosts)
    let held = authority.map { "CA \(SHA256.hash(data: $0).hex.prefix(12))" } ?? "no CA held"
    let place = "\(space.host):\(space.port)"

    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust else {
      return Verdict(
        disposition: .performDefaultHandling, credential: nil, note: "\(place) asked \(space.authenticationMethod)")
    }

    guard let trust = space.serverTrust else {
      return Verdict(disposition: .performDefaultHandling, credential: nil, note: "\(place) sent no certificate")
    }

    var customAnchor = false

    if let authority, let certificate = SecCertificateCreateWithData(nil, authority as CFData) {
      // The CA joins the system's anchors rather than replacing them, so a proxy's public
      // certificate still works.
      SecTrustSetAnchorCertificates(trust, [certificate] as CFArray)
      SecTrustSetAnchorCertificatesOnly(trust, false)
      customAnchor = true
    }

    var error: CFError?

    // Trusted certs answer .useCredential directly: WKWebView can stall on .performDefaultHandling.
    // Untrusted ones fall back to .performDefaultHandling instead of cancelling, which looks like a user cancel.
    guard SecTrustEvaluateWithError(trust, &error) else {
      let why = error.map { CFErrorCopyDescription($0) as String } ?? "untrusted"
      let outcome = customAnchor ? "left to iOS" : "untrusted"

      return Verdict(
        disposition: .performDefaultHandling, credential: nil, note: "\(place), \(held): \(outcome), \(why)",
        rejected: true)
    }

    let outcome = customAnchor ? "trusted" : "trusted by iOS"

    return Verdict(
      disposition: .useCredential, credential: URLCredential(trust: trust), note: "\(place), \(held): \(outcome)")
  }
}

/// `SharingAuthority` in packages/shared/src/sharing/sharing.ts: the authority behind a Visor's and its linked
/// group's LAN certificates, DER as base64 with its SHA-256.
struct SharingAuthority: Decodable {
  struct Held: Decodable {
    let der: String
    let sha256: String
  }

  let authority: Held?

  func verified() throws -> Data? {
    guard let authority else { return nil }

    guard let der = Data(base64Encoded: authority.der), SHA256.hash(data: der).hex == authority.sha256.lowercased()
    else { throw VisorError(status: 0, message: "Visor sent a certificate authority that doesn't match its hash.") }

    return der
  }
}

extension VisorClient {
  public func groupAuthority() async throws -> Data? {
    try await get(Self.authorityPath, as: SharingAuthority.self).verified()
  }

  public static let authorityPath = "/api/sharing/authority"
}

public struct PairingLink: Sendable, Hashable {
  public let origin: URL
  public let caHash: String
  public let code: String
  /// Where the setup page serves the CA, on the LAN over plain HTTP, before anything is trusted. Only
  /// one on the Visor's own host counts, so a link can't send the phone to fetch from anywhere else.
  /// Without one, as for a Visor reached through the owner's own address, the phone signs in with the
  /// certificate iOS trusts and takes the CA over that connection once it's signed in.
  public let caURL: URL?

  public init?(_ url: URL) {
    guard
      url.scheme == "visor", url.host() == "pair",
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
      let origin = items.first(where: { $0.name == "origin" })?.value.flatMap({ Server.parse($0)?.origin }),
      origin.scheme == "https",
      let hash = items.first(where: { $0.name == "ca" })?.value?.lowercased(), hash.count == 64,
      hash.allSatisfy(\.isHexDigit),
      let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty
    else { return nil }

    let caURL = items.first(where: { $0.name == "caUrl" })?.value.flatMap(URL.init(string:))

    self.origin = origin
    caHash = hash
    self.code = code
    self.caURL =
      caURL?.scheme == "http" && caURL?.host()?.lowercased() == origin.host()?.lowercased() ? caURL : nil
  }

  public var fingerprint: String { CertificateFingerprint.shown(caHash) }

  public func offer(against current: Server?) -> PairingOffer {
    guard let current, current.origin.sameOrigin(as: origin) else { return .newVisor }

    return current.authority.map { SHA256.hash(data: $0).hex } == caHash ? .sameVisor : .newCertificate
  }

  public func fetchAuthority(using session: URLSession = .shared) async throws -> Data? {
    guard let caURL else { return nil }

    let host = origin.host() ?? origin.absoluteString
    let data: Data

    do {
      (data, _) = try await session.data(from: caURL)
    } catch {
      throw VisorError.reaching(host, failed: error) ?? CancellationError()
    }

    guard SHA256.hash(data: data).hex == caHash else {
      throw VisorError(status: 0, message: "The certificate didn't match the pairing code. Scan it again.")
    }

    return data
  }
}

public enum PairingOffer: Sendable, Equatable {
  case newVisor
  case sameVisor
  case newCertificate
}

/// A certificate's SHA-256 in upper-case pairs, as Apple's certificate details show it.
public enum CertificateFingerprint {
  public static func shown(_ hex: String) -> String {
    let digits = Array(hex.uppercased())

    return stride(from: 0, to: digits.count, by: 2).map { String(digits[$0..<min($0 + 2, digits.count)]) }
      .joined(separator: " ")
  }

  public static func short(_ hex: String) -> String {
    let digits = Array(hex.prefix(16))

    return stride(from: 0, to: digits.count, by: 4).map { String(digits[$0..<min($0 + 4, digits.count)]) }
      .joined(separator: " ")
  }

  public static func shown(_ certificate: Data) -> String { shown(SHA256.hash(data: certificate).hex) }
}

extension Sequence where Element == UInt8 {
  public var hex: String { map { String(format: "%02x", $0) }.joined() }
}

extension VisorClient {
  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

  public static func escape(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
  }

  public static func path(_ base: String, _ query: KeyValuePairs<String, String>) -> String {
    path(base, Array(query))
  }

  public static func path(_ base: String, _ query: [(key: String, value: String)]) -> String {
    base + "?" + query.map { "\(escape($0.key))=\(escape($0.value))" }.joined(separator: "&")
  }
}
