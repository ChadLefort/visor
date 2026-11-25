import CryptoKit
import Foundation

/// A failed request: the server's own `{ error }` when it gave one, or why Visor couldn't be reached.
/// `ConnectionFailure.swift` words the ways a connection fails.
public struct VisorError: LocalizedError, Sendable, Equatable {
  public let status: Int
  public let message: String
  public let kind: Kind

  public init(status: Int, message: String, kind: Kind = .server) {
    self.status = status
    self.message = message
    self.kind = kind
  }

  public var errorDescription: String? { message }
  public var signedOut: Bool { status == 401 }

  /// Whether Visor turned the request down itself, as when it doesn't know the thing or the owner
  /// signed out, so asking again won't help. A busy or slow server's 408 and 429 are worth retrying.
  public var refused: Bool { (400..<500).contains(status) && ![408, 429].contains(status) }
}

/// The session cookie the server set at sign-in, by its name, which differs over HTTPS.
public struct SessionCookie: Codable, Sendable, Hashable {
  public let name: String
  public let value: String

  public init(name: String, value: String) {
    self.name = name
    self.value = value
  }
}

/// Where Visor is and how to trust it: a certificate the phone trusts, or one its Visor CA issued.
public struct Server: Codable, Sendable, Hashable {
  public let origin: URL
  /// The Visor CA's certificate, DER, from pairing. Linked instances share it and their leaves renew,
  /// so the app trusts the CA rather than one leaf.
  public let authority: Data?

  public init(origin: URL, authority: Data? = nil) {
    self.origin = origin
    self.authority = authority
  }

  /// Reads a typed address, adding https:// when there's no scheme.
  public static func parse(_ text: String, authority: Data? = nil) -> Server? {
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
}

/// Talks to one Visor over HTTP as the signed-in owner.
public final class VisorClient: Sendable {
  public let server: Server
  public let cookie: SessionCookie?
  let session: URLSession
  /// Streams stay open for as long as they're read, so they have a session without a time limit.
  /// Their own watchdog ends one that goes quiet.
  let streams: URLSession

  private static let encoder = JSONEncoder()
  private static let decoder = JSONDecoder()

  /// Hears each answer that was a server failure, with its status and the part of Visor it was
  /// for, like `tickets`, never the path or what came back. The app sets it once at launch to
  /// report them, and the share extension leaves it unset.
  nonisolated(unsafe) public static var serverFailed: (@Sendable (_ status: Int, _ area: String) -> Void)?

  public init(server: Server, cookie: SessionCookie?, configuration: URLSessionConfiguration = .default) {
    self.server = server
    self.cookie = cookie

    // Off the network, a request fails at once and says so, rather than waiting for one. The app
    // reads again when the network comes back.
    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    configuration.timeoutIntervalForRequest = 30
    configuration.waitsForConnectivity = false

    let streaming = (configuration.copy() as? URLSessionConfiguration) ?? .default
    let trust = TrustDelegate(authority: server.authority)

    // Long enough for a picture or a voice answer over a slow mobile network.
    configuration.timeoutIntervalForResource = 120
    session = URLSession(configuration: configuration, delegate: trust, delegateQueue: nil)
    streams = URLSession(configuration: streaming, delegate: trust, delegateQueue: nil)
  }

  deinit {
    session.finishTasksAndInvalidate()
    streams.finishTasksAndInvalidate()
  }

  /// The Visor's host name or address, as failures name it.
  public var host: String { server.origin.host() ?? server.origin.absoluteString }

  /// This client's session, for a web view to show the Visor's pages at `url` signed in as it.
  public func webCookie(for url: URL) -> HTTPCookie? {
    guard let cookie, let host = url.host() else { return nil }

    return HTTPCookie(properties: [
      .name: cookie.name, .value: cookie.value, .domain: host, .path: "/",
      .secure: url.scheme == "https" ? "TRUE" : "FALSE",
    ])
  }

  /// Runs a request, turning a failure to reach Visor into words for the owner, and one that was
  /// cancelled into a `CancellationError`.
  func reaching<T>(_ host: String? = nil, _ work: () async throws -> T) async throws -> T {
    do {
      return try await work()
    } catch {
      throw VisorError.reaching(host ?? self.host, failed: error) ?? CancellationError()
    }
  }

  func request(_ path: String, method: String = "GET", body: Data? = nil) throws -> URLRequest {
    guard let url = URL(string: path, relativeTo: server.origin) else { throw URLError(.badURL) }

    var request = URLRequest(url: url.absoluteURL)

    request.httpMethod = method
    request.httpBody = body

    if let cookie { request.setValue("\(cookie.name)=\(cookie.value)", forHTTPHeaderField: "Cookie") }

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
  func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response) = try await reaching { try await session.data(for: request) }

    return try checked(data, response)
  }

  private func checked(_ data: Data, _ response: URLResponse) throws -> (Data, HTTPURLResponse) {
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }

    guard (200..<300).contains(http.statusCode) else {
      if http.statusCode >= 500 {
        let area = http.url?.pathComponents.dropFirst(2).first ?? "api"

        Self.serverFailed?(http.statusCode, area)
      }

      let message = (try? Self.decoder.decode([String: JSONValue].self, from: data))?["error"]?.string

      throw VisorError.answered(http.statusCode, message: message, host: host)
    }

    return (data, http)
  }

  public func get<T: Decodable>(_ path: String, as type: T.Type = T.self) async throws -> T {
    try Self.decoder.decode(type, from: await data(for: request(path)).0)
  }

  public func post<T: Decodable>(
    _ path: String, _ body: some Encodable = [String: String](), as type: T.Type = T.self
  ) async throws -> T {
    let (data, _) = try await data(
      for: request(path, method: "POST", body: try Self.encoder.encode(body)))

    return try Self.decoder.decode(type, from: data.isEmpty ? Data("null".utf8) : data)
  }

  public func put<T: Decodable>(
    _ path: String, _ body: some Encodable, as type: T.Type = T.self
  ) async throws -> T {
    let (data, _) = try await data(
      for: request(path, method: "PUT", body: try Self.encoder.encode(body)))

    return try Self.decoder.decode(type, from: data)
  }

  /// The raw bytes at a path, like a voice clip's audio.
  public func download(_ path: String) async throws -> Data {
    try await data(for: request(path)).0
  }

  /// A write whose body is a file, sent as it's read, like an upload too large to hold in memory.
  public func post<T: Decodable>(_ path: String, bodyFile: URL, as type: T.Type = T.self) async throws -> T {
    let request = try request(path, method: "POST")
    let (data, response) = try await reaching { try await session.upload(for: request, fromFile: bodyFile) }

    return try Self.decoder.decode(type, from: try checked(data, response).0)
  }

  /// A write whose answer the app doesn't read.
  public func send(_ path: String, _ body: some Encodable = [String: String]()) async throws {
    try await data(for: request(path, method: "POST", body: try Self.encoder.encode(body)))
  }

  /// Signs in as the owner and gives the session cookie the server set.
  public func signIn(username: String, password: String) async throws -> SessionCookie {
    let body = try Self.encoder.encode(["username": username, "password": password])
    let (_, response) = try await data(
      for: request("/api/auth/sign-in/username", method: "POST", body: body))

    return try sessionCookie(response)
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

  private func sessionCookie(_ response: HTTPURLResponse) throws -> SessionCookie {
    let fields = response.allHeaderFields.reduce(into: [String: String]()) { fields, entry in
      if let key = entry.key as? String, let value = entry.value as? String { fields[key] = value }
    }
    let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: server.origin)

    guard let cookie = cookies.first(where: { $0.name.hasSuffix("session_token") }) else {
      throw VisorError(status: 401, message: "Visor didn't start a session.")
    }

    return SessionCookie(name: cookie.name, value: cookie.value)
  }

  /// The server-sent events at a path, until the stream ends or fails.
  public func events(_ path: String) -> AsyncThrowingStream<ServerSentEvent, any Error> {
    let request = Result {
      var request = try request(path)

      request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
      request.timeoutInterval = .infinity

      return request
    }
    let session = streams
    let host = host

    return AsyncThrowingStream { continuation in
      let task = Task {
        do {
          let (bytes, response) = try await session.bytes(for: request.get())
          let status = (response as? HTTPURLResponse)?.statusCode ?? 0

          guard status == 200 else {
            throw status >= 500
              ? VisorError.answered(status, message: nil, host: host)
              : VisorError(status: status, message: "The stream closed.")
          }

          var parser = ServerSentEventParser()
          var chunk: [UInt8] = []

          chunk.reserveCapacity(4096)

          for try await byte in bytes {
            chunk.append(byte)

            // A newline can end an event, so the parser sees each line as it lands.
            if byte == 0x0A || chunk.count >= 4096 {
              for event in parser.feed(chunk) { continuation.yield(event) }

              chunk.removeAll(keepingCapacity: true)
            }
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: VisorError.reaching(host, failed: error) ?? CancellationError())
        }
      }

      continuation.onTermination = { _ in task.cancel() }
    }
  }
}

/// Trusts what the system trusts, and also certificates the paired Visor CA issued. It follows no
/// redirects, so a linked sign-in's 303 comes back with its cookie.
final class TrustDelegate: NSObject, URLSessionTaskDelegate, Sendable {
  let authority: Data?

  init(authority: Data?) {
    self.authority = authority
  }

  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge
  ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    ServerTrust.answer(challenge, authority: authority)
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> URLRequest? { nil }
}

/// How the app answers a server's certificate, for its own requests and its web views alike.
public enum ServerTrust {
  /// Trusts what the system trusts, and also certificates the paired Visor CA issued.
  public static func answer(
    _ challenge: URLAuthenticationChallenge, authority: Data?
  ) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    let verdict = judge(challenge, authority: authority)

    return (verdict.disposition, verdict.credential)
  }

  /// An answer to a server's certificate, and what it was based on, for a page that stays blank to
  /// say: the host, the CA it was checked against by its SHA-256, and how it went.
  public struct Verdict {
    public let disposition: URLSession.AuthChallengeDisposition
    public let credential: URLCredential?
    public let note: String
    /// Whether iOS will turn the certificate down, which a web view may never report.
    public var rejected = false
  }

  public static func judge(_ challenge: URLAuthenticationChallenge, authority: Data?) -> Verdict {
    let space = challenge.protectionSpace
    let held = authority.map { "CA \(SHA256.hash(data: $0).hex.prefix(12))" } ?? "no CA held"
    let place = "\(space.host):\(space.port)"

    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust else {
      return Verdict(
        disposition: .performDefaultHandling, credential: nil, note: "\(place) asked \(space.authenticationMethod)")
    }

    guard let trust = space.serverTrust else {
      return Verdict(disposition: .performDefaultHandling, credential: nil, note: "\(place) sent no certificate")
    }

    guard let authority, let certificate = SecCertificateCreateWithData(nil, authority as CFData) else {
      var error: CFError?

      // Answered outright either way: a web view handed one back to iOS may never go on or fail.
      guard SecTrustEvaluateWithError(trust, &error) else {
        let why = error.map { CFErrorCopyDescription($0) as String } ?? "untrusted"

        return Verdict(
          disposition: .performDefaultHandling, credential: nil, note: "\(place), \(held): untrusted, \(why)",
          rejected: true)
      }

      return Verdict(
        disposition: .useCredential, credential: URLCredential(trust: trust),
        note: "\(place), \(held): trusted by iOS")
    }

    // The CA joins the system's anchors rather than replacing them, so a proxy's public
    // certificate still works.
    SecTrustSetAnchorCertificates(trust, [certificate] as CFArray)
    SecTrustSetAnchorCertificatesOnly(trust, false)

    var error: CFError?

    // A certificate the CA didn't issue goes to the system, which turns it down as untrusted.
    // Cancelling here would make it look like the owner cancelled.
    guard SecTrustEvaluateWithError(trust, &error) else {
      let why = error.map { CFErrorCopyDescription($0) as String } ?? "untrusted"

      return Verdict(
        disposition: .performDefaultHandling, credential: nil, note: "\(place), \(held): left to iOS, \(why)",
        rejected: true)
    }

    return Verdict(
      disposition: .useCredential, credential: URLCredential(trust: trust), note: "\(place), \(held): trusted")
  }
}

/// `SharingAuthority` in packages/shared/src/sharing.ts: the authority behind a Visor's and its linked
/// group's LAN certificates, DER as base64 with its SHA-256.
struct SharingAuthority: Decodable {
  struct Held: Decodable {
    let der: String
    let sha256: String
  }

  let authority: Held?

  /// The certificate, once its SHA-256 is the one it came with; nil when the Visor has none yet.
  func verified() throws -> Data? {
    guard let authority else { return nil }

    guard let der = Data(base64Encoded: authority.der), SHA256.hash(data: der).hex == authority.sha256.lowercased()
    else { throw VisorError(status: 0, message: "Visor sent a certificate authority that doesn't match its hash.") }

    return der
  }
}

extension VisorClient {
  /// The authority behind the LAN certificates of this Visor and its linked group, for a phone
  /// signed in through an address it already trusts.
  public func groupAuthority() async throws -> Data? {
    try await get("/api/sharing/authority", as: SharingAuthority.self).verified()
  }
}

/// What an "Add a phone" code carries: `visor://pair?origin=…&ca=…&code=…&caUrl=…`.
public struct PairingLink: Sendable, Hashable {
  public let origin: URL
  /// The CA certificate's SHA-256, as hex.
  public let caHash: String
  public let code: String
  /// Where the setup page serves the CA, on the LAN over plain HTTP, before anything is trusted.
  public let caURL: URL

  public init?(_ url: URL) {
    guard
      url.scheme == "visor", url.host() == "pair",
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
      let origin = items.first(where: { $0.name == "origin" })?.value.flatMap({ Server.parse($0)?.origin }),
      origin.scheme == "https",
      let hash = items.first(where: { $0.name == "ca" })?.value?.lowercased(), hash.count == 64,
      hash.allSatisfy(\.isHexDigit),
      let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty,
      let caURL = items.first(where: { $0.name == "caUrl" })?.value.flatMap(URL.init(string:)),
      caURL.scheme == "http", caURL.host() != nil
    else { return nil }

    self.origin = origin
    caHash = hash
    self.code = code
    self.caURL = caURL
  }

  /// Fetches the CA and keeps it only when its SHA-256 is the one the code named.
  public func fetchAuthority(using session: URLSession = .shared) async throws -> Data {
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

extension SHA256.Digest {
  /// The digest as lower-case hex, as a pairing code and a Visor's advert give a CA's.
  var hex: String { map { String(format: "%02x", $0) }.joined() }
}

extension VisorClient {
  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

  /// A value for a URL's path segment or query with everything but letters, digits and `-._~`
  /// escaped, so `&`, `+`, `=` and `/` in a folder, a time zone or a search reach the server as they are.
  public static func escape(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
  }

  /// A path with its query, each value escaped.
  public static func path(_ base: String, _ query: KeyValuePairs<String, String>) -> String {
    base + "?" + query.map { "\(escape($0.key))=\(escape($0.value))" }.joined(separator: "&")
  }
}
