import Foundation
import Testing

@testable import VisorKit

struct LoopbackAuthTests {
  @Test func buildsOnlyCallbacksTheServerAccepts() throws {
    struct Cases: Decodable {
      struct Item: Decodable {
        let name: String
        let url: String
        let valid: Bool
      }

      let callbacks: [Item]
    }

    let cases = try sharedFixture("packages/shared/src/auth/mobile-callback.fixtures.json", as: Cases.self)

    let valid = Set(cases.callbacks.filter(\.valid).map(\.url))
    let invalid = Set(cases.callbacks.filter { !$0.valid }.map(\.url))

    for port: UInt16 in [1_024, 54_321] {
      let built = try #require(MobileAuthCallback.loopbackURL(port: port))

      #expect(valid.contains(built.absoluteString), "\(port)")
    }

    for port: UInt16 in [80, 1_023] {
      #expect(MobileAuthCallback.loopbackURL(port: port) == nil)
      #expect(invalid.contains("http://127.0.0.1:\(port)\(MobileAuthCallback.loopbackPath)"), "\(port)")
    }
  }

  @Test func buildsMobileStartURLWithLoopbackCallback() throws {
    let server = try #require(Server.parse("https://visor.example.com"))
    let client = VisorClient(server: server, cookie: nil)
    let pkce = PkceChallenge(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
    let callback = try #require(MobileAuthCallback.loopbackURL(port: 54_321))

    for method in [MobileSignInMethod.oidc, .passkey] {
      let startURL = try #require(client.mobileSignInURL(method, codeChallenge: pkce.challenge, callback: callback))
      let components = try #require(URLComponents(url: startURL, resolvingAgainstBaseURL: false))
      let queryItems = Dictionary(uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") })

      #expect(queryItems["code_challenge"] == pkce.challenge)
      #expect(queryItems["code_challenge_method"] == "S256")
      #expect(queryItems[MobileAuthCallback.loopbackParam] == callback.absoluteString)
    }
  }

  @Test func parsesLoopbackHTTPRequestsAndRendersVisorLandingPage() {
    let path = MobileAuthCallback.loopbackPath
    let port: UInt16 = 54_321

    func raw(_ lines: [String]) -> Data { Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8) }

    #expect(
      LoopbackAuthHTTP.parse(raw(["GET \(path)?claim=secret-token HTTP/1.1", "Host: 127.0.0.1:\(port)"]), port: port)
        == .callback(.claim("secret-token"))
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["GET \(path)?error=access_denied HTTP/1.1", "Host: [::1]:\(port)"]), port: port)
        == .callback(.error("access_denied"))
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["GET \(path) HTTP/1.1", "Host: 127.0.0.1:\(port)"]), port: port)
        == .missingParameters
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["GET /favicon.ico HTTP/1.1", "Host: 127.0.0.1:\(port)"]), port: port)
        == .notFound
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["POST \(path)?claim=a HTTP/1.1", "Host: 127.0.0.1:\(port)"]), port: port)
        == .methodNotAllowed
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["GET \(path)?claim=a HTTP/1.1", "Host: evil.example:\(port)"]), port: port)
        == .malformed
    )
    #expect(
      LoopbackAuthHTTP.parse(raw(["GET \(path)?claim=a HTTP/1.1", "Host: 127.0.0.1:11111"]), port: port)
        == .malformed
    )
    #expect(
      LoopbackAuthHTTP.parse(
        raw(["GET //evil.example\(path)?claim=a HTTP/1.1", "Host: 127.0.0.1:\(port)"]), port: port)
        == .malformed
    )
    #expect(
      LoopbackAuthHTTP.parse(Data("GET \(path)?claim=partial HTTP/1.1\r\nHost: 127.0.0.1:\(port)".utf8), port: port)
        == .incomplete
    )
    #expect(
      LoopbackAuthHTTP.parse(Data(repeating: 65, count: LoopbackAuthHTTP.maxRequestBytes), port: port)
        == .tooLarge
    )

    let okText = String(decoding: LoopbackAuthHTTP.response(for: .callback(.claim("secret-token"))), as: UTF8.self)

    #expect(okText.hasPrefix("HTTP/1.1 200 OK\r\n"))
    #expect(okText.contains("Cache-Control: no-store"))
    #expect(okText.contains("Content-Security-Policy:"))
    #expect(okText.contains("Signed in, you can close this tab and return to Visor."))
    #expect(okText.contains("<svg"))
    #expect(!okText.contains("secret-token"))

    let errorText = String(
      decoding: LoopbackAuthHTTP.response(for: .callback(.error("<script>alert(1)</script>"))), as: UTF8.self
    )

    #expect(errorText.hasPrefix("HTTP/1.1 200 OK\r\n"))
    #expect(!errorText.contains("<script>"))
    #expect(errorText.contains("Sign-in didn&#39;t finish"))
  }

  @Test func loopbackAuthServerReceivesClaimIgnoresFaviconAndClosesAfterOneShot() async throws {
    let server = LoopbackAuthServer(theme: .oneDark, timeout: .seconds(5))
    let callbackURL = try await server.start()

    #expect(callbackURL.host() == "127.0.0.1")
    #expect(callbackURL.path() == MobileAuthCallback.loopbackPath)

    let session = URLSession(configuration: .ephemeral)

    defer { session.invalidateAndCancel() }

    let waitTask = Task { try await server.waitForCallback() }

    var favicon = try #require(URLComponents(url: callbackURL, resolvingAgainstBaseURL: false))
    favicon.path = "/favicon.ico"

    let (_, faviconResponse) = try await session.data(from: try #require(favicon.url))
    let faviconHTTP = try #require(faviconResponse as? HTTPURLResponse)

    #expect(faviconHTTP.statusCode == 404)

    var hit = try #require(URLComponents(url: callbackURL, resolvingAgainstBaseURL: false))
    hit.queryItems = [URLQueryItem(name: "claim", value: "live-loopback-claim")]

    let (body, response) = try await session.data(from: try #require(hit.url))
    let http = try #require(response as? HTTPURLResponse)

    #expect(http.statusCode == 200)
    #expect(String(decoding: body, as: UTF8.self).contains("Signed in, you can close this tab and return to Visor."))
    #expect(try await waitTask.value == .claim("live-loopback-claim"))

    await #expect(throws: Error.self) {
      _ = try await session.data(from: try #require(hit.url))
    }
  }

  @Test func loopbackAuthServerReceivesErrorAndClosesAfterOneShot() async throws {
    let server = LoopbackAuthServer(theme: .oneDark, timeout: .seconds(5))
    let callbackURL = try await server.start()
    let session = URLSession(configuration: .ephemeral)

    defer { session.invalidateAndCancel() }

    let waitTask = Task { try await server.waitForCallback() }
    var hit = try #require(URLComponents(url: callbackURL, resolvingAgainstBaseURL: false))
    hit.queryItems = [URLQueryItem(name: "error", value: "access_denied")]

    let (body, response) = try await session.data(from: try #require(hit.url))
    let http = try #require(response as? HTTPURLResponse)

    #expect(http.statusCode == 200)
    #expect(String(decoding: body, as: UTF8.self).contains("Sign-in was denied by your identity provider."))
    #expect(try await waitTask.value == .error("access_denied"))

    await #expect(throws: Error.self) {
      _ = try await session.data(from: try #require(hit.url))
    }
  }

  @Test func loopbackAuthServerStopsOnCancelAndTimeout() async throws {
    let cancelled = LoopbackAuthServer(timeout: .seconds(5))
    let cancelledURL = try await cancelled.start()
    let waitCancelled = Task { try await cancelled.waitForCallback() }

    waitCancelled.cancel()

    await #expect(throws: CancellationError.self) {
      _ = try await waitCancelled.value
    }

    let session = URLSession(configuration: .ephemeral)

    defer { session.invalidateAndCancel() }

    await #expect(throws: Error.self) {
      _ = try await session.data(from: cancelledURL)
    }

    let timedOut = LoopbackAuthServer(timeout: .milliseconds(80))
    _ = try await timedOut.start()

    await #expect(throws: LoopbackAuthError.timedOut) {
      _ = try await timedOut.waitForCallback()
    }
  }
}
