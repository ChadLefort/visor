import Foundation
import Testing
import VisorKit

@testable import Visor

@Suite(.serialized)
struct MentionSearchTests {
  @Test func theListShowsWhatItHasWhileAnotherInstanceNeverAnswers() async throws {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [SleepingInstance.self]

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))
    let client = VisorClient(server: server, cookie: nil, configuration: configuration)
    let app = AppModel(showing: client)
    defer {
      app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
      app.group.forget()
    }

    let search = MentionSearch()

    await search.search(
      "", app: app, client: client, instances: [LinkMember(url: "https://studio.invalid", name: "Studio")],
      directory: nil, ticket: "TEST-428")

    #expect(search.options.contains { $0.token == "studio" })
    #expect(search.options.contains { $0.token == MentionRules.shared.newAgent })

    for _ in 0..<100 where !search.options.contains(where: { $0.token == "reviewer" }) {
      try await Task.sleep(for: .milliseconds(20))
    }

    #expect(search.options.contains { $0.token == "reviewer" })
  }
}

nonisolated private final class SleepingInstance: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}

  override func startLoading() {
    guard let url = request.url, !url.path().hasSuffix("/remote-chats") else { return }

    let known = url.path() == "/api/agent-definitions"

    guard
      let response = HTTPURLResponse(
        url: url, statusCode: known ? 200 : 404, httpVersion: "HTTP/1.1",
        headerFields: ["Content-Type": "application/json"])
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(
      self,
      didLoad: Data(
        (known ? #"[{"name":"Reviewer","description":"Reviews a change"}]"# : #"{"error":"Not here."}"#).utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
}
