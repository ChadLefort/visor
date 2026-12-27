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

  @Test func workThatTakesAWhileOpensInThePaneThatStartedIt() async throws {
    let app = try twoPanes(top: "two", bottom: "one")
    defer { stop(app) }

    let asked = app.panes.focused
    let other = try #require(app.panes.others(than: asked.id).first)
    let starting = Task.immediate { await app.startWork(on: "TEST-415", runtime: .project) }

    app.panes.focus(other.id)
    await starting.value

    #expect(asked.route == .conversation("TEST-415"))
    #expect(other.route == .conversation("one"))
  }

  @Test func aChatOnScreenInOnePaneNeverOpensInTheOther() throws {
    let app = try twoPanes(top: "two", bottom: "one")
    defer { stop(app) }

    let top = app.panes.focused
    let bottom = try #require(app.panes.others(than: top.id).first)

    app.path.append(.conversation("one"))
    #expect(app.panes.focused === bottom && top.route == .conversation("two"))

    app.panes.focus(top.id)
    app.push(.conversation("one"), in: top.navigation)
    #expect(app.panes.focused === bottom && top.route == .conversation("two"))

    app.panes.focus(top.id)
    app.newPane([.conversation("one")])
    #expect(app.panes.focused === bottom && app.panes.panes.count == 2)

    app.panes.focus(top.id)
    app.path = []
    app.path = [.conversation("two"), .jiraIssue("TEST-428")]
    app.panes.focus(bottom.id)
    app.path.append(.conversation("two"))
    app.panes.focus(top.id)
    app.path.removeLast()
    #expect(top.route == .conversation("two"), "Going back to a chat always works")
  }

  @Test func aPaneLeftOnGitHubStaysThereUntilTheVisorSaysItHasNone() throws {
    let app = try twoPanes(top: "two", bottom: "one")
    defer { stop(app) }

    #expect(!app.reachable(.github))

    app.navigation.tab = .github
    #expect(app.reachable(.github) && !app.reachable(.jira))

    app.panes.close(app.panes.others(than: app.panes.focused.id)[0].id)
    #expect(!app.reachable(.github), "One pane has its bar, which only lists what is there")
  }

  @Test func aNotificationsChatIsFoundInThePaneThatHasItUnderItsPicker() throws {
    let app = try twoPanes(top: "two", bottom: "one")
    defer { stop(app) }

    let top = app.panes.focused
    let bottom = try #require(app.panes.others(than: top.id).first)

    app.panes.ask(bottom.id)
    app.panes.focus(top.id)
    app.openFound(.chat("one"))

    #expect(app.panes.focused === bottom && bottom.asking == nil)
    #expect(top.route == .conversation("two"))
    #expect(app.returnedToInstance, "The app stays where the notification led")
  }

  @Test func aReplyLinkOpensTheChatWithItsComposer() throws {
    let app = try fixtureApp()
    defer { stop(app) }

    app.open(DeepLink.reply("TEST-428").url)

    #expect(app.replying?.key == "TEST-428")
    #expect(app.path.last == .conversation("TEST-428"))
  }

  @Test func linksPickTheirTabs() throws {
    let app = try fixtureApp()
    defer { stop(app) }

    app.open(DeepLink.github.url)
    #expect(app.shownTab == .home, "A link to a place without a tab left Home")
    #expect(app.path == [.github])

    app.open(DeepLink.chats.url)
    #expect(app.shownTab == .chats)

    app.open(DeepLink.search.url)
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

  private func twoPanes(top: String, bottom: String) throws -> AppModel {
    let app = try fixtureApp()

    app.panes.window = PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34)
    app.show([.conversation(bottom)])
    app.newPane([.conversation(top)])

    return app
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
