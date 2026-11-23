import CryptoKit
import Foundation
import Synchronization
import Testing

@testable import VisorKit

/// Answers every request with what the test set, and keeps the last request it saw.
final class StubProtocol: URLProtocol, @unchecked Sendable {
  nonisolated(unsafe) static var answer: (status: Int, headers: [String: String], body: String) = (200, [:], "{}")
  nonisolated(unsafe) static var seen: URLRequest?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.seen = request

    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: Self.answer.status, httpVersion: "HTTP/1.1", headerFields: Self.answer.headers)
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(Self.answer.body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

private func stubbed(_ origin: String) throws -> VisorClient {
  let configuration = URLSessionConfiguration.ephemeral

  configuration.protocolClasses = [StubProtocol.self]

  return VisorClient(
    server: Server(origin: try #require(URL(string: origin))), cookie: nil, configuration: configuration)
}

/// Every test that answers through `StubProtocol`, one at a time, since they share its answer.
@Suite(.serialized) struct StubbedNetworkTests {

  @Test func writesEscapeEachPartOfTheirRoute() async throws {
    let client = try stubbed("https://glados.aperture.example")

    StubProtocol.answer = (204, [:], "")

    try await client.rerun("aperture/test chambers", job: 7)
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/github/jobs/aperture/test%20chambers/7/rerun")

    try await client.assign("TEST/1", to: nil)
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/jira/issues/TEST%2F1/assignee")

    try await client.stop("chat/1")
    #expect(StubProtocol.seen?.url?.path(percentEncoded: true) == "/api/tickets/chat%2F1/stop")
  }

  @Test func redeemsALinkedSignInForItsCookieWithoutFollowingIt() async throws {
    StubProtocol.answer = (
      303, ["Location": "/chat/abc", "Set-Cookie": "__Secure-visor.session_token=linked; Path=/; Secure; HttpOnly"], ""
    )

    let client = try stubbed("https://glados.aperture.example")
    let claim = URL(string: "https://glados.aperture.example/api/auth/linked?claim=fixture-claim&next=%2Fchat%2Fabc")!

    #expect(try await client.redeem(claim) == SessionCookie(name: "__Secure-visor.session_token", value: "linked"))
  }

  @Test func refusesASignInLinkForAnotherVisor() async throws {
    let client = try stubbed("https://glados.aperture.example")

    await #expect(throws: VisorError.self) {
      try await client.redeem(URL(string: "https://elsewhere.example/api/auth/linked?claim=x")!)
    }

    // Another Visor on the same Mac would answer with its own session.
    StubProtocol.answer = (303, ["Set-Cookie": "visor.session_token=other; Path=/"], "")

    await #expect(throws: VisorError.self) {
      try await client.redeem(URL(string: "https://glados.aperture.example:3143/api/auth/linked?claim=x")!)
    }
  }
  @Test func keepsOnlyTheCertificateTheCodeNamed() async throws {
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

  @Test func keepsTheSecureSessionCookieAndSendsTheOrigin() async throws {
    StubProtocol.answer = (
      200,
      ["Set-Cookie": "__Secure-visor.session_token=abc.def; Path=/; HttpOnly; Secure; SameSite=Lax"],
      #"{"ok":true}"#
    )

    let cookie = try await stubbed("https://visor.example.com").signIn(username: "owner", password: "fixture-password")

    #expect(cookie == SessionCookie(name: "__Secure-visor.session_token", value: "abc.def"))
    #expect(StubProtocol.seen?.value(forHTTPHeaderField: "Origin") == "https://visor.example.com")
  }

  @Test func reportsTheServersError() async throws {
    StubProtocol.answer = (401, [:], #"{"error":"Invalid username or password."}"#)

    await #expect(throws: VisorError.self) {
      try await stubbed("https://visor.example.com").signIn(username: "owner", password: "wrong")
    }
  }
}
