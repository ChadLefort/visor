import Foundation
import Testing
import VisorKit

@testable import Visor

private nonisolated struct HostFixture: Sendable {
  let url: String
  let name: String
  let peerURL: String
  let peerName: String
  let summary: String
  let modelID: String
  let temperature: Double

  func client() throws -> VisorClient { try StubVisor.client(url) { (200, body(for: $0.url?.path())) } }

  private func body(for path: String?) -> String {
    switch path {
    case "/api/dashboard":
      #"""
      {"tickets":[],"archivedCount":0,"chats":[{"key":"chat-1","source":"local","kind":"chat",
        "summary":"\#(summary)","description":"","mode":"manual","status":"waiting",
        "stage":"chat","stages":[],"createdAt":"2026-12-12T10:00:00Z",
        "updatedAt":"2026-12-12T10:00:00Z","results":[]}]}
      """#
    case "/api/needs": #"{"rows":[],"dismissed":[],"loading":false}"#
    case "/api/models/available":
      #"""
      {"models":[{"provider":"anthropic","id":"\#(modelID)","name":"\#(modelID)",
        "thinkingLevels":[]}],"preferences":{"favorites":[]}}
      """#
    case "/api/home-assistant/weather":
      #"{"weather":{"temperature":\#(temperature),"unit":"°F","condition":"sunny"}}"#
    case "/api/link":
      #"""
      {"linked":true,"self":"\#(url)","members":[
        {"url":"\#(url)","name":"\#(name)"},
        {"url":"\#(peerURL)","name":"\#(peerName)"}]}
      """#
    case "/api/link/now":
      #"[{"instance":{"url":"\#(peerURL)","name":"\#(peerName)"},"items":[]}]"#
    default: "{}"
    }
  }
}

@MainActor
struct InstanceSwitchingTests {
  private let mac = "https://switch-mac.local:3141"
  private let studio = "https://switch-studio.local:3141"

  private func makeClients() throws -> (VisorClient, VisorClient) {
    let home = try HostFixture(
      url: mac, name: "Mac", peerURL: studio, peerName: "Studio",
      summary: "Mac chat", modelID: "claude-mac", temperature: 72
    ).client()
    let remote = try HostFixture(
      url: studio, name: "Studio", peerURL: mac, peerName: "Mac",
      summary: "Studio chat", modelID: "claude-studio", temperature: 48
    ).client()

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
