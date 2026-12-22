import Foundation
import Testing
import VisorKit

@testable import Visor

@Suite(.serialized)
struct RouterTests {
  @Test func jiraStartOpensTheChat() async throws {
    let app = try fixtureApp()
    defer { stop(app) }

    await app.startWork(on: "TEST-415", runtime: .project)

    #expect(app.shownTab == .home)
    #expect(app.path == [.conversation("TEST-415")])
  }

  @Test func aReplyLinkOpensTheChatWithItsComposer() throws {
    let app = try fixtureApp()
    defer { stop(app) }

    app.open(try #require(URL(string: "visor://reply/TEST-428")))

    #expect(app.replying?.key == "TEST-428")
    #expect(app.path.last == .conversation("TEST-428"))
  }

  @Test func linksPickTheirTabs() throws {
    let app = try fixtureApp()
    defer { stop(app) }

    app.open(try #require(URL(string: "visor://github")))
    #expect(app.shownTab == .home, "A link to a place without a tab left Home")
    #expect(app.path == [.github])

    app.open(try #require(URL(string: "visor://chats")))
    #expect(app.shownTab == .chats)

    app.open(try #require(URL(string: "visor://search")))
    #expect(app.paletteOpen)
  }

  // oxlint-disable-next-line visor/comments -- hosted tests share the simulator app's defaults
  /// The tests run inside the app, so whatever the simulator's Visor last saved, the tab bar's places
  /// above all, goes first. `PlaceStore.shared` read its defaults once already, so it's reset as well.
  private func fixtureApp() throws -> AppModel {
    UserDefaults.standard.removePersistentDomain(forName: try #require(Bundle.main.bundleIdentifier))
    PlaceStore.shared.reset()

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [JiraStart.self]

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))

    return AppModel(showing: VisorClient(server: server, cookie: nil, configuration: configuration))
  }

  private func stop(_ app: AppModel) {
    app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
    app.group.forget()
  }
}

nonisolated private final class JiraStart: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    let started = request.httpMethod == "POST" && request.url?.path() == "/api/jira/TEST-415/start"

    guard
      let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: started ? 200 : 404, httpVersion: "HTTP/1.1",
        headerFields: ["Content-Type": "application/json"])
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data((started ? #"{"key":"TEST-415"}"# : #"{"error":"Not here."}"#).utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}
