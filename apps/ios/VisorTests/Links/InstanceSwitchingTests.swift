import Foundation
import Synchronization
import Testing
import VisorKit

@testable import Visor

private nonisolated final class SwitchingStub: URLProtocol, @unchecked Sendable {
  struct HostFixture: Sendable {
    let url: String
    let name: String
    let peerURL: String
    let peerName: String
    let summary: String
    let modelID: String
    let temperature: Double
  }

  private static let fixtures = Mutex<[String: HostFixture]>([:])

  static func client(for fixture: HostFixture) throws -> VisorClient {
    let origin = try #require(URL(string: fixture.url))
    let host = try #require(origin.host())

    fixtures.withLock { $0[host] = fixture }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [SwitchingStub.self]

    return VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let host = url.host(),
      let fixture = Self.fixtures.withLock({ $0[host] })
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.cannotFindHost))

      return
    }

    let data: Data

    switch url.path() {
    case "/api/dashboard":
      data = Data(
        #"""
        {"tickets":[],"archivedCount":0,"chats":[{"key":"chat-1","source":"local","kind":"chat",
          "summary":"\#(fixture.summary)","description":"","mode":"manual","status":"waiting",
          "stage":"chat","stages":[],"createdAt":"2026-12-12T10:00:00Z",
          "updatedAt":"2026-12-12T10:00:00Z","results":[]}]}
        """#.utf8)
    case "/api/needs":
      data = Data(#"{"rows":[],"loading":false}"#.utf8)
    case "/api/models/available":
      data = Data(
        #"""
        {"models":[{"provider":"anthropic","id":"\#(fixture.modelID)","name":"\#(fixture.modelID)",
          "thinkingLevels":[]}],"preferences":{"favorites":[]}}
        """#.utf8)
    case "/api/home-assistant/weather":
      data = Data(
        #"""
        {"weather":{"temperature":\#(fixture.temperature),"unit":"°F","condition":"sunny"}}
        """#.utf8)
    case "/api/link":
      data = Data(
        #"""
        {"linked":true,"self":"\#(fixture.url)","members":[
          {"url":"\#(fixture.url)","name":"\#(fixture.name)"},
          {"url":"\#(fixture.peerURL)","name":"\#(fixture.peerName)"}]}
        """#.utf8)
    case "/api/link/now":
      data = Data(
        #"""
        [{"instance":{"url":"\#(fixture.peerURL)","name":"\#(fixture.peerName)"},"items":[]}]
        """#.utf8)
    default:
      data = Data(#"{}"#.utf8)
    }

    guard
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1",
        headerFields: ["Content-Type": "application/json"])
    else { return }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: data)
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

@MainActor
struct InstanceSwitchingTests {
  private let mac = "https://switch-mac.local:3141"
  private let studio = "https://switch-studio.local:3141"

  private func makeClients() throws -> (VisorClient, VisorClient) {
    let home = try SwitchingStub.client(
      for: .init(
        url: mac, name: "Mac", peerURL: studio, peerName: "Studio",
        summary: "Mac chat", modelID: "claude-mac", temperature: 72))
    let remote = try SwitchingStub.client(
      for: .init(
        url: studio, name: "Studio", peerURL: mac, peerName: "Mac",
        summary: "Studio chat", modelID: "claude-studio", temperature: 48))

    return (home, remote)
  }

  @Test func storesRestoreCachedSnapshotsAcrossSwitches() async throws {
    let (home, remote) = try makeClients()
    let live = LiveDashboard()
    let catalog = ModelCatalog()
    let sources = HomeSources()
    let homeQueries = QueryStore(client: home, disk: nil)
    let remoteQueries = QueryStore(client: remote, disk: nil)

    live.follow(homeQueries, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(home)
    sources.attach(homeQueries)
    await live.refresh()
    await catalog.load()
    await sources.loadWeather(nil)

    #expect(live.dashboard?.chats?.first?.summary == "Mac chat")
    #expect(live.needsLoaded == true)
    #expect(catalog.models.first?.id == "claude-mac")
    #expect(sources.weather?.temperature == 72)

    live.follow(remoteQueries, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(remote)
    sources.attach(remoteQueries)
    #expect(live.dashboard == nil)
    #expect(catalog.models.isEmpty)
    #expect(sources.weather == nil)

    await live.refresh()
    await catalog.load()
    await sources.loadWeather(nil)
    #expect(live.dashboard?.chats?.first?.summary == "Studio chat")
    #expect(catalog.models.first?.id == "claude-studio")
    #expect(sources.weather?.temperature == 48)

    live.follow(homeQueries, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(home)
    sources.attach(homeQueries)
    #expect(live.dashboard?.chats?.first?.summary == "Mac chat")
    #expect(live.needsLoaded == true)
    #expect(catalog.models.first?.id == "claude-mac")
    #expect(sources.weather?.temperature == 72)

    live.follow(remoteQueries, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(remote)
    sources.attach(remoteQueries)
    #expect(live.dashboard?.chats?.first?.summary == "Studio chat")
    #expect(catalog.models.first?.id == "claude-studio")
    #expect(sources.weather?.temperature == 48)
    #expect(live.rail.jira == false)

    live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(nil)
    sources.attach(QueryStore(client: nil, disk: nil))
    let fresh = QueryStore(client: home, disk: nil)

    live.follow(fresh, surfaces: false, arrived: { _ in }, signedOut: {})
    catalog.attach(home)
    sources.attach(fresh)
    #expect(live.dashboard == nil)
    #expect(live.rail.jira == nil)
    #expect(catalog.models.isEmpty)
    #expect(sources.weather == nil)
  }

  @Test func homeLoadsItsCardsAgainOnceItReachesAServer() throws {
    let (home, _) = try makeClients()
    let sources = HomeSources()
    let unreached = sources.origin(of: HomeCard.defaults, dashboard: nil)

    sources.attach(QueryStore(client: home, disk: nil))

    let reached = sources.origin(of: HomeCard.defaults, dashboard: nil)

    #expect(reached != unreached)
    #expect(sources.origin(of: HomeCard.defaults, dashboard: nil) == reached)
  }

  @Test func appModelPreservesNavigationAndCachedGroupAcrossInstanceSwitches() async throws {
    let (home, remote) = try makeClients()
    let app = AppModel(showing: home)

    defer {
      app.group.forget()
      app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
      UserDefaults.standard.removeObject(forKey: AppModel.shownInstanceKey)
    }

    await app.group.load()
    #expect(app.group.link?.members.count == 2)

    let studioMember = try #require(app.group.link?.members.first { $0.url == studio })

    app.group.keep(remote, for: studioMember)
    app.tab = .chats
    app.path = [.conversation("mac-chat"), .settings]

    await app.switchTo(studioMember)
    #expect(app.viewing?.url == studio)
    #expect(app.group.members.count == 2)
    #expect(app.group.link == nil)
    #expect(app.tab == .home)
    #expect(app.path.isEmpty)

    await app.group.load()
    #expect(app.group.link?.selfURL == studio)

    app.tab = .work
    app.path = [.conversation("studio-chat")]

    app.switchHome()
    #expect(app.viewing == nil)
    #expect(app.group.link?.selfURL == mac)
    #expect(app.tab == .chats)
    #expect(app.path == [.conversation("mac-chat")])

    await app.switchTo(studioMember)
    #expect(app.viewing?.url == studio)
    #expect(app.group.link?.selfURL == studio)
    #expect(app.tab == .work)
    #expect(app.path == [.conversation("studio-chat")])
  }

  @Test func unsavedSettingsStayWithTheirInstance() async throws {
    let (home, remote) = try makeClients()
    let homeQueries = QueryStore(client: home, disk: nil)
    let remoteQueries = QueryStore(client: remote, disk: nil)
    let store = SettingsStore()

    await store.load(homeQueries)
    store.stage(.cloneFolder, .string("~/mac"))

    await store.load(remoteQueries)
    #expect(store.pending.isEmpty)

    store.stage(.cloneFolder, .string("~/studio"))
    store.discard()

    await store.load(homeQueries)
    #expect(store.pending == [.cloneFolder: .string("~/mac")])
  }

  @Test func returningHomeCancelsInFlightSwitch() async throws {
    let (home, remote) = try makeClients()
    let app = AppModel(showing: home)

    defer {
      app.group.forget()
      app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
      UserDefaults.standard.removeObject(forKey: AppModel.shownInstanceKey)
    }

    await app.group.load()

    let studioMember = try #require(app.group.link?.members.first { $0.url == studio })
    let macMember = try #require(app.group.link?.members.first { $0.url == mac })

    app.group.keep(remote, for: studioMember)

    let before = app.switchGeneration

    app.switchHome()
    #expect(app.switchGeneration > before)

    let afterHome = app.switchGeneration

    await app.switchTo(macMember)
    #expect(app.switchGeneration > afterHome)
    #expect(app.viewing == nil)
    #expect(app.switchingTo == nil)
  }

  @Test func groupRemembersLastSeenWhenPeerAnswersAndClearsOnForget() async throws {
    let (home, _) = try makeClients()
    let group = LinkedGroup()

    group.follow(home) {}
    defer { group.forget() }

    await group.load()

    let studioMember = try #require(group.members.first { $0.url == studio })

    #expect(group.lastSeen(on: studioMember) != nil)

    group.forget()
    #expect(group.lastSeen(on: studioMember) == nil)
  }
}
