import CryptoKit
import Foundation

/// A failed request: the server's own `{ error }` when it gave one.
public struct VisorError: LocalizedError, Sendable, Equatable {
  public let status: Int
  public let message: String

  public init(status: Int, message: String) {
    self.status = status
    self.message = message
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

  private static let encoder = JSONEncoder()
  private static let decoder = JSONDecoder()

  public init(server: Server, cookie: SessionCookie?, configuration: URLSessionConfiguration = .default) {
    self.server = server
    self.cookie = cookie

    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    configuration.timeoutIntervalForRequest = 30
    configuration.waitsForConnectivity = true

    session = URLSession(
      configuration: configuration,
      delegate: TrustDelegate(authority: server.authority),
      delegateQueue: nil
    )
  }

  deinit { session.finishTasksAndInvalidate() }

  func request(_ path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
    var request = URLRequest(url: URL(string: path, relativeTo: server.origin)!.absoluteURL)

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
    var parts = URLComponents(url: server.origin, resolvingAgainstBaseURL: false)!

    parts.path = ""

    return parts.string ?? server.origin.absoluteString
  }

  @discardableResult
  func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response) = try await session.data(for: request)
    let http = response as! HTTPURLResponse

    guard (200..<300).contains(http.statusCode) else {
      let message =
        (try? Self.decoder.decode([String: JSONValue].self, from: data))?["error"]?.string
        ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode).capitalized

      throw VisorError(status: http.statusCode, message: message)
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
    guard Self.sameOrigin(claim, server.origin) else {
      throw VisorError(status: 400, message: "That sign-in is for another Visor.")
    }

    let (_, response) = try await session.data(for: URLRequest(url: claim))

    guard let http = response as? HTTPURLResponse, (200..<400).contains(http.statusCode) else {
      throw VisorError(
        status: (response as? HTTPURLResponse)?.statusCode ?? 0, message: "Visor didn't sign you in there.")
    }

    return try sessionCookie(http)
  }

  // Linked instances can share a host on different ports, so the port counts too.
  private static func sameOrigin(_ a: URL, _ b: URL) -> Bool {
    let port = { (url: URL) in url.port ?? (url.scheme == "https" ? 443 : 80) }

    return a.scheme == b.scheme && a.host() == b.host() && port(a) == port(b)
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
    var streamRequest = request(path)

    streamRequest.setValue("text/event-stream", forHTTPHeaderField: "Accept")
    streamRequest.timeoutInterval = .infinity

    let request = streamRequest
    let session = session

    return AsyncThrowingStream { continuation in
      let task = Task {
        do {
          let (bytes, response) = try await session.bytes(for: request)
          let status = (response as? HTTPURLResponse)?.statusCode ?? 0

          guard status == 200 else { throw VisorError(status: status, message: "The stream closed.") }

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
          continuation.finish(throwing: error)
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
    guard
      challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
      let trust = challenge.protectionSpace.serverTrust,
      let authority, let certificate = SecCertificateCreateWithData(nil, authority as CFData)
    else { return (.performDefaultHandling, nil) }

    // The CA joins the system's anchors rather than replacing them, so a proxy's public
    // certificate still works.
    SecTrustSetAnchorCertificates(trust, [certificate] as CFArray)
    SecTrustSetAnchorCertificatesOnly(trust, false)

    return SecTrustEvaluateWithError(trust, nil)
      ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> URLRequest? { nil }
}

/// What an "Add a phone" code carries: `visor://pair?origin=…&ca=…&code=…`.
public struct PairingLink: Sendable, Hashable {
  public let origin: URL
  /// The CA certificate's SHA-256, as hex.
  public let caHash: String
  public let code: String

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

    self.origin = origin
    caHash = hash
    self.code = code
  }

  /// Where the setup page serves the CA, on the LAN over plain HTTP, before anything is trusted.
  public var caURL: URL? {
    var parts = URLComponents()

    parts.scheme = "http"
    parts.host = origin.host()
    parts.port = 3140
    parts.path = "/phone/ca.der"
    parts.queryItems = [URLQueryItem(name: "code", value: code)]

    return parts.url
  }

  /// Fetches the CA and keeps it only when its SHA-256 is the one the code named.
  public func fetchAuthority(using session: URLSession = .shared) async throws -> Data {
    guard let caURL else { throw VisorError(status: 0, message: "The pairing code has no address.") }

    let (data, _) = try await session.data(from: caURL)

    guard Self.hex(SHA256.hash(data: data)) == caHash else {
      throw VisorError(status: 0, message: "The certificate didn't match the pairing code. Scan it again.")
    }

    return data
  }

  static func hex(_ digest: SHA256.Digest) -> String {
    digest.map { String(format: "%02x", $0) }.joined()
  }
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
