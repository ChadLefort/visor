import Foundation
import Observation
import SwiftUI
import UIKit
import VisorKit

/// The app's connection to Visor, shared by every screen: who's signed in, which Visor is shown, and
/// which tab is open with where each tab's stack stands. What it shows is read by the stores it holds.
@Observable
final class AppModel {
  /// The one model, which intents from widgets, controls and notifications reach.
  static let shared = AppModel()

  let live = LiveDashboard()
  let group = LinkedGroup()
  let homeSources = HomeSources()
  let sites = SitesStore()
  let catalog = ModelCatalog()
  /// The Rex sessions on Visor's machine, kept between the terminal list and its panes.
  let rex = RexList()
  let connectivity = Connectivity()

  private(set) var server: Server?
  private(set) var client: VisorClient?
  private(set) var owner: Owner?
  /// The owner's profile photo, as Settings in Visor took it; nil shows their initials.
  private(set) var ownerPhoto: UIImage?
  /// Whether the GitHub CLI is installed where Visor runs, which GitHub's pages read through. The
  /// dashboard doesn't carry it, so it's read from `/api/tools`; nil until it answers.
  private var githubInstalled: Bool?
  /// Set while the app first reaches Visor, at launch or after signing in, until its session answers.
  private(set) var connecting = false
  /// Set when the session ended and the owner needs to sign in again.
  private(set) var signedOut = false
  /// Why the owner is back at sign-in, when it wasn't their choice.
  private(set) var signedOutReason: String?
  /// A pairing in progress: the server and its CA, waiting for the owner's sign-in.
  var pairing: Server?

  /// The tab picked; Home stands in for one that left the tab bar.
  var tab: Place = .home
  var paths: [Place: [Route]] = [:]
  var sidebarOpen = false
  var paletteOpen = false
  /// The new chat composer, open over the tab shown while this is set, perhaps in a project.
  var compose: NewChatRequest?
  /// Home's Sentinel's eye, which reads the greeting and follows typing in the new chat composer.
  let homeEye = SentinelEye()
  /// Sentinel open over everything, and how it was asked to listen; nil while it's closed.
  var sentinel: SentinelRequest?
  /// A conversation whose composer opens once it shows, as a Live Activity's Reply asks.
  var replying: ReplyRequest?
  var failure: String?
  /// Counts the times the app came to the front or the network changed, for screens with streams of
  /// their own to reconnect.
  private(set) var wakes = 0

  /// The linked instance the whole app shows, as the web switches to one; nil for this phone's own Visor.
  private(set) var viewing: LinkMember?
  /// This phone's own Visor's name in the group, for the way back.
  private(set) var homeName: String?
  /// This phone's own Visor while another is shown: its sign-in, push and presence stay there.
  @ObservationIgnored private var ownVisor: VisorClient?
  @ObservationIgnored private var ownURL: String?
  @ObservationIgnored private var loading: Task<Void, Never>?
  @ObservationIgnored private var connectingLimit: Task<Void, Never>?

  init() {
    connectivity.start { [weak self] in self?.wake() }

    #if DEBUG
      if let server = DemoMode.server {
        do {
          try SavedSession.keep(server, cookie: nil)
        } catch {
          failure = error.localizedDescription
        }

        connect(VisorClient(server: server, cookie: nil, configuration: DemoMode.configuration))

        if let link = DemoMode.link { open(link) }

        if DemoMode.quickAsk { DemoMode.walkQuickAsk() }
        if let activity = DemoMode.activity { DemoMode.showRuns(activity) }

        return
      }
    #endif

    if let saved = SavedSession.saved {
      connect(VisorClient(server: saved.server, cookie: saved.cookie))
    } else {
      signedOut = true
    }
  }

  #if DEBUG
    /// Shows `client`'s Visor and saves nothing, as the snapshot tests do with their fixture Visor.
    init(showing client: VisorClient) {
      connect(client)
    }
  #endif

  /// The tab bar's places: Home, then the owner's picks that are on and set up on the Visor shown.
  var tabs: [Place] { PlaceStore.shared.bar(reachable) }

  var shownTab: Place { tabs.contains(tab) ? tab : .home }

  /// The stack of the tab on screen, which screens push onto.
  var path: [Route] {
    get { paths[shownTab] ?? [] }
    set { paths[shownTab] = newValue }
  }

  /// Opens screens as a link names them from Home. One that starts at a tab's place opens in that
  /// tab; anything else opens in the tab on screen, in place of what it had open. None is Home.
  func show(_ routes: [Route]) {
    sidebarOpen = false

    guard let root = routes.first else {
      tab = .home
      paths[.home] = []

      return
    }

    if let place = Place(root: root), tabs.contains(place) {
      tab = place
      paths[place] = Array(routes.dropFirst())
    } else {
      path = routes
    }
  }

  var dashboard: Dashboard? { live.dashboard }
  var homeCards: [HomeCard] { homeSources.cards(dashboard) }

  func conversation(_ key: String) -> Ticket? { dashboard?.conversation(key) }

  /// The client of this phone's own Visor, whichever one the app shows.
  var homeClient: VisorClient? { ownVisor ?? client }

  /// This phone's own Visor, which what the system shows outside the app acts on: notifications, the
  /// Live Activity, widgets and Siri, while a linked one is on screen too.
  func ownClient() throws -> VisorClient {
    guard let homeClient else { throw NotSignedIn() }

    return homeClient
  }

  /// The dashboard of this phone's own Visor, for Siri and Spotlight; nil while a linked one is shown.
  var ownDashboard: Dashboard? { viewing == nil ? dashboard : nil }

  func reachable(_ place: Place) -> Bool { place.reachable(dashboard, gh: githubInstalled == true) }

  func signIn(server: Server, username: String, password: String) async throws {
    let cookie = try await SavedSession.signIn(server: server, username: username, password: password)

    signedOutReason = nil
    connect(VisorClient(server: server, cookie: cookie))
  }

  func signOut(reason: String? = nil) {
    signedOutReason = reason
    SavedSession.forget()
    // A linked Visor being looked at, and the sign-ins to the others, belong to who's signing out.
    viewing = nil
    ownVisor = nil
    ownURL = nil
    homeName = nil
    group.forget()
    show(nil)
    SpotlightIndex.clear()
    sites.forget()
    Task {
      await EditorWebView.forgetStorage()
      await SiteWebView.forgetStorage()
    }
    signedOut = true
  }

  /// Takes an "Add a phone" code: fetches the Visor CA, checks it against the code and leaves the
  /// sign-in ready with that server.
  func pair(_ link: PairingLink) {
    Task {
      do {
        pairing = Server(origin: link.origin, authority: try await link.fetchAuthority())
        if !signedOut { signOut() }
      } catch {
        failure = error.localizedDescription
      }
    }
  }

  /// Reaches Visor at launch or after signing in. Sentinel shows until the session answers or the
  /// dashboard lands, for a few seconds at most, so a Visor out of reach still opens on Home with
  /// what's wrong.
  private func connect(_ client: VisorClient) {
    connecting = true
    show(client)
    connectingLimit?.cancel()
    connectingLimit = Task {
      try? await Task.sleep(for: .seconds(6))

      guard !Task.isCancelled else { return }

      connecting = false
    }
  }

  /// Draws everything from one Visor: the one signed in to, a linked one switched to, or none.
  private func show(_ client: VisorClient?) {
    self.client = client
    server = client?.server
    githubInstalled = nil
    live.follow(
      client, surfaces: viewing == nil, arrived: { [weak self] in self?.dashboardArrived($0) },
      signedOut: { [weak self] in await self?.streamSignedOut() })
    homeSources.attach(client)
    catalog.attach(client)
    // What the last Visor was still loading would land in this one's place.
    loading?.cancel()

    guard let client else {
      owner = nil
      ownerPhoto = nil

      return
    }

    signedOut = false
    group.follow(client)
    loading = Task {
      await loadSession()
      connecting = false
      await adoptAuthority()
      await loadPhoto()
      await loadTools()
      await catalog.load()
      await homeSources.loadWeather(dashboard)
      await catalog.loadUsage()
    }
  }

  private func dashboardArrived(_ dashboard: Dashboard) {
    connecting = false

    // Spotlight and Siri find what's on this phone's own Visor, not a linked one being looked at.
    if viewing == nil { SpotlightIndex.update(dashboard) }

    homeSources.dashboardArrived()

    // A list that failed to load, while the server restarted say, is read again once it answers.
    if catalog.models.isEmpty { Task { await catalog.load() } }
  }

  // A session that ended goes the way any other request finding it gone would, once the startup
  // loads, which may be signing in again already, are done.
  private func streamSignedOut() async {
    await loading?.value
    await loadSession()
  }

  private func loadSession() async {
    guard let client else { return }

    // A linked instance's session came from a one-time sign-in, never the owner's password, so one
    // that's gone takes the app back to this phone's own Visor.
    if let instance = viewing {
      let state = try? await client.session()

      if state?.authenticated != true {
        group.forget(instance)
        failure = "\(instance.name) signed you out. Open it again from the sidebar."
        switchHome()
      } else {
        owner = state?.owner
      }

      return
    }

    do {
      let state = try await client.session()

      if state.authenticated { owner = state.owner } else { await renewSession() }
    } catch let error as VisorError where error.signedOut {
      await renewSession()
    } catch {}
  }

  /// A phone signed in through an address it already trusts, rather than Add a phone, has no Visor
  /// authority, which a linked instance's LAN address and the sites Visor mirrors are signed by. It
  /// takes it from this phone's own Visor over the signed-in connection, checked against the hash it
  /// came with, and keeps it with the sign-in.
  private func adoptAuthority() async {
    guard viewing == nil, let client, client.server.authority == nil,
      let authority = try? await client.groupAuthority(), !Task.isCancelled
    else { return }

    let server = Server(origin: client.server.origin, authority: authority)

    try? SavedSession.keep(server, cookie: client.cookie)
    show(VisorClient(server: server, cookie: client.cookie))
  }

  /// Sessions last 30 days; this signs in again with the saved password, behind Face ID.
  private func renewSession() async {
    var known = owner

    if known == nil, let server {
      known = (try? await VisorClient(server: server, cookie: nil).session())?.owner
    }

    guard let server, let owner = known, let password = SavedSession.password() else {
      signOut(reason: "Your session ended. Sign in again.")

      return
    }

    do {
      try await signIn(server: server, username: owner.username, password: password)
    } catch {
      signOut(reason: "Signing in again failed: \(error.localizedDescription)")
    }
  }

  private func loadPhoto() async {
    ownerPhoto = (try? await client?.profilePhoto()).flatMap(UIImage.init(data:))
  }

  private func loadTools() async {
    if let installed = try? await client?.githubInstalled() { githubInstalled = installed }
  }

  /// Back in front, or the network changed: a quiet stream reopens at once and the rest reads again.
  func wake() {
    wakes += 1

    Task { await refresh() }
  }

  /// Reads what's shown again, and returns once it has, for a pull to refresh.
  func refresh() async {
    live.reconnect()

    async let dashboard: Void = live.refresh()
    async let group: Void = group.load()
    async let models: Void = catalog.models.isEmpty ? catalog.load() : ()
    async let weather: Void = homeSources.loadWeather(self.dashboard)
    async let usage: Void = catalog.loadUsage()

    _ = await (dashboard, group, models, weather, usage)
  }

  /// Runs a write the owner asked for on the Visor shown and says what went wrong instead of throwing; nil
  /// when it failed.
  @discardableResult
  func attempt<T>(_ what: String, _ action: (VisorClient) async throws -> T) async -> T? {
    guard let client else { return nil }

    return await attempt(what, on: client, action)
  }

  /// The same on another Visor, like a linked conversation's.
  @discardableResult
  func attempt<T>(_ what: String, on client: VisorClient, _ action: (VisorClient) async throws -> T) async -> T? {
    do {
      return try await action(client)
    } catch {
      if let problem = VisorError.reaching(client.host, failed: error) { failure = "\(what): \(problem.message)" }

      return nil
    }
  }

  /// The same, for a button that doesn't wait on it.
  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    Task { await attempt(what, action) }
  }

  /// Shows a linked instance across the whole app, as the web's instance switcher does; this phone's
  /// own Visor shows again with `switchHome`.
  func switchTo(_ instance: LinkMember) async {
    sidebarOpen = false

    if instance.url == group.link?.selfURL, ownVisor == nil { return }

    if instance.url == ownURL { return switchHome() }

    do {
      let linked = try await linkedClient(instance)

      if ownVisor == nil {
        ownVisor = client
        ownURL = group.link?.selfURL
        homeName = group.link?.members.first { $0.url == group.link?.selfURL }?.name
      }

      viewing = instance
      leaveTabs()
      show(linked)
    } catch {
      failure = LinkedGroup.problem(error, instance: instance)
    }
  }

  func switchHome() {
    guard let ownVisor else { return }

    viewing = nil
    self.ownVisor = nil
    ownURL = nil
    leaveTabs()
    show(ownVisor)
  }

  private func leaveTabs() {
    paths = [:]
    tab = .home
  }

  /// A session on a linked instance, signing in there the first time.
  func linkedClient(_ instance: LinkMember) async throws -> VisorClient {
    if let ownVisor, instance.url == ownURL { return ownVisor }

    if let client, instance.url == viewing?.url { return client }

    guard let home = homeClient else { throw NotSignedIn() }

    #if DEBUG
      if DemoMode.fakeLinked {
        group.keep(home, for: instance)

        return home
      }
    #endif

    return try await group.session(on: instance, through: home)
  }

  func forgetLinked(_ instance: LinkMember) { group.forget(instance) }

  /// Opens what a Needs you row is about: its conversation here or on the instance it lives on, or
  /// the page it names, like a pull request, on the Visor that listed it.
  func openNeed(_ row: NeedRow) {
    if row.conversation == nil, let instance = row.instance, row.linkedKey == nil, let routes = row.link?.routes {
      return openThere(routes, on: instance)
    }

    if row.conversation == nil, let instance = row.instance, let key = row.linkedKey {
      if ownVisor != nil, instance.url == ownURL {
        switchHome()
        show([.conversation(key)])

        return
      }

      let member = group.link?.members.first { $0.url == instance.url } ?? instance

      return path.append(.linked(key, member))
    }

    path += row.link?.routes ?? []
  }

  /// Opens a linked instance's own row, like its pull request, on that instance, as the web does:
  /// that instance reads its own GitHub and Jira.
  func openThere(_ routes: [Route], on instance: LinkMember) {
    if ownVisor != nil, instance.url == ownURL {
      switchHome()
      path = routes

      return
    }

    Task {
      await switchTo(instance)

      if viewing?.url == instance.url { path = routes }
    }
  }

  /// Opens a linked item where the web would: on the instance whose chat waits on the owner when
  /// that one is linked here too, or else on its own.
  func openLinked(_ item: LinkedItem, on instance: LinkMember) {
    if let waiting = item.remoteWaiting, let there = group.link?.others.first(where: { $0.url == waiting.instance.url })
    {
      path.append(.linked(waiting.chat.key, there))
    } else {
      path.append(.linked(item.key, instance))
    }
  }

  /// Opens a linked instance's `/chat/<key>` page in the app; false when it isn't one of the group's.
  func openRelayed(_ link: URL) -> Bool {
    let parts = link.pathComponents.filter { $0 != "/" }

    guard parts.count == 2, parts[0] == "chat", let instance = group.link?.other(at: link) else { return false }

    path.append(.linked(parts[1], instance))

    return true
  }
}

/// There's no Visor to ask: the phone isn't signed in, or hasn't reached its Visor yet.
struct NotSignedIn: LocalizedError {
  var errorDescription: String? { "Sign in to Visor first." }
}

/// A chat to start in the new chat composer, perhaps in a project.
struct NewChatRequest: Equatable {
  var folder: Project?
}

/// A Reply on a conversation. Each is its own, so another while the conversation shows opens its
/// composer again.
struct ReplyRequest: Equatable {
  let key: String
  // swiftlint:disable:next unused_declaration - the synthesized == compares it, so each request is a new one
  let ask = UUID()
}
