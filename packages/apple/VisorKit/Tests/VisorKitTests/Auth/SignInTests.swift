import CryptoKit
import Foundation
import Testing

@testable import VisorKit

final class StubProtocol: URLProtocol, @unchecked Sendable {
  typealias Answer = (status: Int, headers: [String: String], body: String)

  nonisolated(unsafe) static var answer: Answer = (200, [:], "{}")
  nonisolated(unsafe) static var handler: ((URLRequest) -> Answer)?
  nonisolated(unsafe) static var seen: URLRequest?
  nonisolated(unsafe) static var seenBody: Data?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.seen = request
    Self.seenBody = Self.readBody(from: request)

    let reply = Self.handler?(request) ?? Self.answer

    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers)
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}

  private static func readBody(from request: URLRequest) -> Data? {
    if let body = request.httpBody { return body }

    guard let stream = request.httpBodyStream else { return nil }

    stream.open()
    defer { stream.close() }

    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 4096)

    while stream.hasBytesAvailable {
      let read = stream.read(&buffer, maxLength: buffer.count)

      if read <= 0 { break }

      data.append(buffer, count: read)
    }

    return data
  }
}

func stubConfiguration() -> URLSessionConfiguration {
  let configuration = URLSessionConfiguration.ephemeral

  configuration.protocolClasses = [StubProtocol.self]

  return configuration
}

private func stubbed(_ origin: String) throws -> VisorClient {
  VisorClient(
    server: Server(origin: try #require(URL(string: origin))), cookie: nil, configuration: stubConfiguration())
}

private final class Heard: @unchecked Sendable {
  private let lock = NSLock()
  private var heard: [String] = []

  var calls: [String] { lock.withLock { heard } }

  func add(_ status: Int, _ area: String) { lock.withLock { heard.append("\(status) \(area)") } }
}

private func seenJSON() throws -> [String: JSONValue] {
  let body = try #require(StubProtocol.seenBody)

  return try JSONDecoder().decode([String: JSONValue].self, from: body)
}

/// Every test that answers through `StubProtocol`, one at a time, since they share its answer.
@Suite(.serialized) struct StubbedNetworkTests {

  @Test func writesEscapeEachPartOfTheirRoute() async throws {
    StubProtocol.handler = nil

    let client = try stubbed("https://glados.aperture.example")

    StubProtocol.answer = (204, [:], "")

    try await GitHubService.rerun("aperture/test chambers", job: 7, of: 1).run(on: client)
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/github/jobs/aperture/test%20chambers/7/rerun")

    try await JiraService.assign("TEST/1", to: nil).run(on: client)
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/jira/issues/TEST%2F1/assignee")

    try await client.stop("chat/1")
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/tickets/chat%2F1/stop")
  }

  @Test func aServerOlderThanTheAppSaysToUpdateItRatherThanFailingLater() async throws {
    StubProtocol.handler = nil

    let client = try stubbed("https://glados.aperture.example")

    // From before servers sent a level.
    StubProtocol.answer = (200, [:], #"{"authenticated":true,"requiresAuth":true,"owner":null}"#)
    await #expect(throws: VisorError.serverOutdated) { try await client.session() }

    StubProtocol.answer = (200, [:], #"{"authenticated":true,"requiresAuth":true,"owner":null,"api":0}"#)
    await #expect(throws: VisorError.serverOutdated) { try await client.session() }

    StubProtocol.answer = (
      200, [:], #"{"authenticated":true,"requiresAuth":true,"owner":null,"api":\#(Contract.shared.serverApiLevel)}"#
    )
    #expect(try await client.session().authenticated)
    #expect(VisorError.serverOutdated.message.contains("Update your Visor"))
  }

  @Test func anApprovalNamesTheStageTheOwnerSaw() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (200, [:], #"{"ok":true}"#)

    try await stubbed("https://glados.aperture.example").approve("TEST/1", stage: "review")

    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/tickets/TEST%2F1/approve")
    #expect(try seenJSON() == ["stage": .string("review")])
  }

  @Test func redeemsALinkedSignInForItsCookieWithoutFollowingIt() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      303, ["Location": "/chat/abc", "Set-Cookie": "__Secure-visor.session_token=linked; Path=/; Secure; HttpOnly"], ""
    )

    let client = try stubbed("https://glados.aperture.example")
    let claim = try #require(
      URL(string: "https://glados.aperture.example/api/auth/linked?claim=fixture-claim&next=%2Fchat%2Fabc"))

    #expect(try await client.redeem(claim) == SessionCookie(name: "__Secure-visor.session_token", value: "linked"))
  }

  @Test func refusesASignInLinkForAnotherVisor() async throws {
    StubProtocol.handler = nil

    let client = try stubbed("https://glados.aperture.example")
    let elsewhere = try #require(URL(string: "https://elsewhere.example/api/auth/linked?claim=x"))

    await #expect(throws: VisorError.self) {
      try await client.redeem(elsewhere)
    }

    // Another Visor on the same Mac would answer with its own session.
    StubProtocol.answer = (303, ["Set-Cookie": "visor.session_token=other; Path=/"], "")

    let otherPort = try #require(URL(string: "https://glados.aperture.example:3143/api/auth/linked?claim=x"))

    await #expect(throws: VisorError.self) {
      try await client.redeem(otherPort)
    }
  }

  @Test func keepsOnlyTheCertificateTheCodeNamed() async throws {
    StubProtocol.handler = nil

    let certificate = Data("fixture certificate".utf8)
    let hash = SHA256.hash(data: certificate).hex
    let url = try #require(
      URL(
        string: "visor://pair?origin=https://visor.local&ca=\(hash)&code=c&caUrl=http://visor.local:3140/phone/ca.der"))
    let link = try #require(PairingLink(url))
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [StubProtocol.self]
    StubProtocol.answer = (200, [:], "fixture certificate")

    #expect(try await link.fetchAuthority(using: URLSession(configuration: configuration)) == certificate)

    StubProtocol.answer = (200, [:], "someone else's certificate")

    await #expect(throws: VisorError.self) {
      try await link.fetchAuthority(using: URLSession(configuration: configuration))
    }
  }

  @Test func signsOutOnTheServer() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (200, [:], #"{"success":true}"#)

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))),
      cookie: SessionCookie(name: "visor.session_token", value: "abc"), configuration: stubConfiguration())

    try await client.signOut()

    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.path == "/api/auth/sign-out")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Cookie") == "visor.session_token=abc")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "https://visor.example.com")
  }

  @Test func tellsTheReporterItWasGivenAboutServerFailures() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (502, [:], "")

    let heard = Heard()
    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: stubConfiguration(), serverFailed: { heard.add($0, $1) })

    await #expect(throws: VisorError.self) { try await client.stop("TEST-1") }
    #expect(heard.calls == ["502 tickets"])
  }

  @Test func readsAuthMethodsAndFallsBackOn404ForOlderServers() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200, [:],
      ##"{"password":true,"passkey":true,"oidc":{"preset":"authentik","displayName":"Authentik","color":"#fd4b2d","ink":"#ffffff"}}"##
    )

    let client = try stubbed("https://visor.example.com")
    let methods = try await client.authMethods()

    #expect(StubProtocol.seen?.url?.path == "/api/auth/methods")
    #expect(StubProtocol.seen?.url?.query == nil)
    #expect(methods.passkey)
    #expect(
      methods.oidc == OidcMethod(preset: "authentik", displayName: "Authentik", color: "#fd4b2d", ink: "#ffffff"))

    StubProtocol.answer = (200, [:], #"{"password":true,"oidc":null}"#)

    #expect(try await client.authMethods() == .passwordOnly)

    StubProtocol.answer = (404, [:], #"{"error":"Endpoint not found."}"#)

    #expect(try await client.authMethods() == .passwordOnly)

    StubProtocol.answer = (200, [:], #"{"password":false,"passkey":false,"oidc":null}"#)

    #expect(try await client.authMethods().password == false)
  }

  @Test func saysWhatIsWrongWithANewPasswordOnceItIsTypedAgain() {
    #expect(NewPassword.problem("short", again: "") == nil)
    #expect(NewPassword.problem("the cake is a lie", again: "the cake") == nil)
    #expect(NewPassword.problem("the cake is a lie", again: "the pie") == "The passwords don't match.")
  }

  @Test func keepsTheSecureSessionCookieAndSendsTheOrigin() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200,
      ["Set-Cookie": "__Secure-visor.session_token=abc.def; Path=/; HttpOnly; Secure; SameSite=Lax"],
      #"{"authenticated":true,"requiresAuth":true}"#
    )

    let result = try await stubbed("https://visor.example.com").signIn(username: "owner", password: "fixture-password")

    #expect(
      result
        == .signedIn(
          session: SessionCookie(name: "__Secure-visor.session_token", value: "abc.def"), trustDevice: nil))
    #expect(StubProtocol.seen?.url?.path == "/api/auth/sign-in")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "https://visor.example.com")
    #expect(try seenJSON()["rememberMe"] == .bool(true))
  }

  @Test func sendsSavedTrustDeviceCookieAndCapturesRotatedCookie() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200,
      [
        "Set-Cookie":
          "__Secure-visor.session_token=fresh.sess; Path=/; HttpOnly; Secure; SameSite=Lax, __Secure-visor.trust_device=rotated.trust; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT; HttpOnly; Secure"
      ],
      #"{"authenticated":true,"requiresAuth":true}"#
    )

    let savedTrust = SessionCookie(name: "__Secure-visor.trust_device", value: "old.trust")
    let result = try await stubbed("https://visor.example.com").signIn(
      username: "owner", password: "fixture-password", trustDeviceCookie: savedTrust)

    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Cookie") == "__Secure-visor.trust_device=old.trust")
    #expect(
      result
        == .signedIn(
          session: SessionCookie(name: "__Secure-visor.session_token", value: "fresh.sess"),
          trustDevice: SessionCookie(name: "__Secure-visor.trust_device", value: "rotated.trust")))
  }

  @Test func returnsTwoFactorChallengeWithPendingCookie() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200,
      ["Set-Cookie": "__Secure-visor.two_factor=pending.2fa; Path=/; HttpOnly; Secure; SameSite=Lax"],
      #"{"twoFactorRedirect":true,"twoFactorMethods":["totp","backup-code","future-method"]}"#
    )

    let result = try await stubbed("https://visor.example.com").signIn(username: "owner", password: "fixture-password")

    #expect(
      result
        == .twoFactorRequired(
          pendingCookie: SessionCookie(name: "__Secure-visor.two_factor", value: "pending.2fa"),
          methods: [.totp, .backupCode]))
  }

  @Test func verifiesTotpAndBackupCodesWithPendingCookie() async throws {
    StubProtocol.handler = nil

    let client = try stubbed("https://visor.example.com")
    let pending = SessionCookie(name: "__Secure-visor.two_factor", value: "pending.2fa")

    StubProtocol.answer = (
      200,
      [
        "Set-Cookie":
          "__Secure-visor.session_token=totp.sess; Path=/; Secure, __Secure-visor.trust_device=trusted.30d; Path=/; Secure"
      ],
      #"{"authenticated":true,"requiresAuth":true}"#
    )

    let totp = try await client.verifyTwoFactor(
      code: " 123456 ", isBackupCode: false, trustDevice: true, pendingCookie: pending)

    #expect(StubProtocol.seen?.url?.path == "/api/auth/two-factor/verify-totp")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Cookie") == "__Secure-visor.two_factor=pending.2fa")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "https://visor.example.com")
    #expect(try seenJSON()["code"] == .string("123456"))
    #expect(try seenJSON()["trustDevice"] == .bool(true))
    #expect(totp.session == SessionCookie(name: "__Secure-visor.session_token", value: "totp.sess"))
    #expect(totp.trustDevice == SessionCookie(name: "__Secure-visor.trust_device", value: "trusted.30d"))

    StubProtocol.answer = (
      200,
      ["Set-Cookie": "__Secure-visor.session_token=backup.sess; Path=/; Secure"],
      #"{"authenticated":true,"requiresAuth":true}"#
    )

    let backup = try await client.verifyTwoFactor(
      code: "abcde-12345", isBackupCode: true, trustDevice: false, pendingCookie: pending)

    #expect(StubProtocol.seen?.url?.path == "/api/auth/two-factor/verify-backup-code")
    #expect(try seenJSON()["code"] == .string("abcde-12345"))
    #expect(try seenJSON()["trustDevice"] == .bool(false))
    #expect(backup.session == SessionCookie(name: "__Secure-visor.session_token", value: "backup.sess"))
    #expect(backup.trustDevice == nil)
  }

  @Test func redeemsMobileClaimWithPkceAndBuildsStartURLs() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200,
      ["Set-Cookie": "__Secure-visor.session_token=oidc.sess; Path=/; HttpOnly; Secure"],
      #"{"authenticated":true,"requiresAuth":true}"#
    )

    let client = try stubbed("https://visor.example.com")
    // RFC 7636 Appendix B test vector.
    let pkce = PkceChallenge(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")

    #expect(pkce.challenge == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")

    for (method, path) in [
      (MobileSignInMethod.oidc, "/api/auth/oidc/mobile/start"),
      (.passkey, "/api/auth/passkey/mobile/start"),
    ] {
      let startURL = try #require(client.mobileSignInURL(method, codeChallenge: pkce.challenge))
      let components = try #require(URLComponents(url: startURL, resolvingAgainstBaseURL: false))
      let queryItems = Dictionary(uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") })

      #expect(components.host == "visor.example.com")
      #expect(components.path == path)
      #expect(queryItems["code_challenge"] == pkce.challenge)
      #expect(queryItems["code_challenge_method"] == "S256")
    }

    let cookie = try await client.redeemMobileAuth(claim: "one-time-mobile-claim-token", codeVerifier: pkce.verifier)

    #expect(StubProtocol.seen?.url?.path == "/api/auth/mobile/redeem")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "https://visor.example.com")
    #expect(try seenJSON()["claim"] == .string("one-time-mobile-claim-token"))
    #expect(try seenJSON()["codeVerifier"] == .string(pkce.verifier))
    #expect(cookie == SessionCookie(name: "__Secure-visor.session_token", value: "oidc.sess"))
  }

  @Test func generatesRandomPkceS256Challenges() throws {
    let first = try PkceChallenge()
    let second = try PkceChallenge()
    let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")

    #expect(first.verifier.count == 43)
    #expect(first.challenge.count == 43)
    #expect(first.verifier.unicodeScalars.allSatisfy(allowed.contains))
    #expect(first.challenge.unicodeScalars.allSatisfy(allowed.contains))
    #expect(first.verifier != second.verifier)
    #expect(PkceChallenge(verifier: first.verifier).challenge == first.challenge)
  }

  @Test func parsesMobileAuthCallbackClaimsAndErrors() throws {
    let codes = Contract.shared.mobileSignInErrorCodes

    let callback = "https://\(MobileAuthCallback.host)\(MobileAuthCallback.path)"

    func parsed(_ link: String) throws -> MobileAuthCallback? { MobileAuthCallback(try #require(URL(string: link))) }

    #expect(try parsed("\(callback)?claim=one-time-claim") == .claim("one-time-claim"))
    #expect(try parsed("\(callback)?error=\(codes.oidcUnavailable)") == .error(codes.oidcUnavailable))
    #expect(try parsed("\(callback)?error=\(codes.unauthorized)") == .error(codes.unauthorized))
    #expect(try parsed(callback) == nil)
    #expect(try parsed("\(callback)?claim=") == nil)
    #expect(try parsed("\(callback)?error=") == nil)
    #expect(try parsed("visor://auth?claim=abc") == nil)
    #expect(try parsed("https://elsewhere.example\(MobileAuthCallback.path)?claim=abc") == nil)
    #expect(try parsed("https://\(MobileAuthCallback.host)/app/other?claim=abc") == nil)
    #expect(try parsed("http://\(MobileAuthCallback.host)\(MobileAuthCallback.path)?claim=abc") == nil)

    let knownCodes = [
      codes.oidcUnavailable,
      codes.passkeyUnavailable,
      codes.providerUnavailable,
      codes.invalidRequest,
      codes.unauthorized,
      codes.accessDenied,
    ]
    let messages = knownCodes.map(MobileAuthCallback.errorMessage(for:))

    #expect(Set(messages).count == knownCodes.count)

    for (code, message) in zip(knownCodes, messages) {
      #expect(!message.isEmpty)
      #expect(!message.contains(code))
    }

    #expect(MobileAuthCallback.errorMessage(for: "custom_code").contains("custom_code"))
    #expect(TwoFactorMethod.trustDeviceDays > 0)
  }

  @Test func reportsTheServersError() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (401, [:], #"{"error":"Invalid username or password."}"#)

    await #expect(throws: VisorError.self) {
      try await stubbed("https://visor.example.com").signIn(username: "owner", password: "wrong")
    }
  }

  @Test func anUploadSendsTheFileItselfWithItsNameInTheQuery() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200, [:], #"{"id":"0123456789abcdef0123456789abcdef","name":"a & b+c.mov","size":3,"path":"/x"}"#
    )

    let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).mov")

    try Data("abc".utf8).write(to: file)

    defer { try? FileManager.default.removeItem(at: file) }

    _ = try await stubbed("https://visor.example.com").upload(file, name: "a & b+c.mov", terminal: true)

    let url = try #require(StubProtocol.seen?.url)

    #expect(url.path == "/api/uploads")
    #expect(
      URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems == [
        URLQueryItem(name: "name", value: "a & b+c.mov"), URLQueryItem(name: "terminal", value: "1"),
      ])
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Content-Type") == "application/octet-stream")
  }

  @Test func redeemsLocalLaunchClaimForSessionCookie() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (
      200,
      ["Set-Cookie": "visor.session_token=local.sess; Path=/; HttpOnly; SameSite=Strict"],
      #"{"ok":true}"#
    )

    let client = try stubbed("http://127.0.0.1:3141")
    let cookie = try await client.redeemLocalLaunch(claim: "secret-local-claim-token")

    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.path == "/api/auth/local-launch")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "http://127.0.0.1:3141")
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Content-Type") == "application/json")
    #expect(try seenJSON() == ["claim": .string("secret-local-claim-token")])
    #expect(cookie == SessionCookie(name: "visor.session_token", value: "local.sess"))
  }
}

private struct PasswordCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let length: Int
  let accepted: Bool

  var testDescription: String { name }
}

@Test(
  arguments: try sharedFixture("packages/shared/src/auth/owner-password.fixtures.json", as: [PasswordCase].self))
private func takesANewPasswordByItsLength(_ item: PasswordCase) {
  let password = String(repeating: "a", count: item.length)

  #expect(NewPassword.accepts(password) == item.accepted)
  #expect(NewPassword.problem(password, again: password) == (item.accepted ? nil : "Enter 12 to 128 characters."))
}
