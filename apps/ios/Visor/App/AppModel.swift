import Foundation
import Observation
import SwiftUI
import UIKit
import VisorKit

@Observable
final class AppModel {
  /// The one model, which intents from widgets, controls and notifications reach.
  static let shared = AppModel()

  let live = LiveDashboard()
  let group = LinkedGroup()
  let homeSources = HomeSources()
  let sites = SitesStore()
  let catalog = ModelCatalog()
  let rex = RexList()
  let connectivity = Connectivity()

  private(set) var server: Server?
  private(set) var client: VisorClient?
  private(set) var owner: Owner?
  private(set) var ownerPhoto: UIImage?
  /// Whether the GitHub CLI is installed where Visor runs, which GitHub's pages read through. The
  /// dashboard doesn't carry it, so it's read from `/api/tools`; nil until it answers.
  private var githubInstalled: Bool?
  private(set) var connecting = false
  private(set) var signedOut = false
  private(set) var signedOutReason: String?
  private(set) var pendingTwoFactor: PendingTwoFactor?
  private(set) var signInServer: Server?
  var pairing: Server?
  /// A Visor's certificate waiting on the owner, from a pairing link or a nearby advert, before the
  /// phone fetches or trusts anything it names.
  var trustOffer: TrustOffer?
  /// Whether sign-in shows over this signed-in Visor, for another one the owner chose to pair with.
  /// This one stays signed in until that sign-in works.
  private(set) var changingServer = false

  var tab: Place = .home
  var paths: [Place: [Route]] = [:]
  var sidebarOpen = false
  var paletteOpen = false
  var compose: NewChatRequest?
  let homeEye = MascotEye()
  var mascot: MascotRequest?
  var replying: ReplyRequest?
  var failure: String?
  private(set) var wakes = 0

  private(set) var viewing: LinkMember?
  /// Set once the app has come back to the last shown Visor, or a link chose where to go instead.
  var returnedToInstance = false
  private(set) var homeName: String?
  /// This phone's own Visor while another is shown: its sign-in, push and presence stay there.
  @ObservationIgnored private var ownVisor: VisorClient?
  @ObservationIgnored private var ownURL: String?
  @ObservationIgnored private var loading: Task<Void, Never>?
  @ObservationIgnored private var connectingLimit: Task<Void, Never>?
  @ObservationIgnored private var renewing: Task<Void, Never>?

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
        if let key = DemoMode.replyNotice { DemoMode.sendReplyNotice(key) }

        return
      }
    #endif

    if let saved = SavedSession.saved {
      connect(VisorClient(server: saved.server, cookie: saved.cookie, serverFailed: ErrorReporting.serverFailed))
    } else {
      signedOut = true
    }
  }

  #if DEBUG
    init(showing client: VisorClient) {
      connect(client)
    }
  #endif

  var tabs: [Place] { PlaceStore.shared.bar(reachable) }

  var shownTab: Place { tabs.contains(tab) ? tab : .home }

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

  var homeClient: VisorClient? { ownVisor ?? client }

  /// This phone's own Visor, which what the system shows outside the app acts on: notifications, the
  /// Live Activity, widgets and Siri, while a linked one is on screen too.
  func ownClient() throws -> VisorClient {
    guard let homeClient else { throw NotSignedIn() }

    return homeClient
  }

  var ownDashboard: Dashboard? { viewing == nil ? dashboard : nil }

  func reachable(_ place: Place) -> Bool { place.reachable(dashboard, gh: githubInstalled == true) }

  /// A link can come from anywhere, so it only offers its Visor; nothing is fetched or trusted until
  /// the owner says it's theirs.
  func pair(_ link: PairingLink) {
    let current = homeClient?.server ?? signInServer
    let offer = link.offer(against: current)

    guard offer != .sameVisor || signedOut else {
      failure = "This iPhone already signs in to \(link.origin.host() ?? "that Visor")."

      return
    }

    trustOffer = TrustOffer(link, offer: offer)
  }

  func accept(_ offer: TrustOffer) {
    trustOffer = nil

    Task {
      do {
        pairing = Server(origin: offer.origin, authority: try await offer.authority())
        if !signedOut { changingServer = true }
      } catch {
        failure = error.localizedDescription
      }
    }
  }

  func stopChangingServer() {
    changingServer = false
    pairing = nil
    pendingTwoFactor = nil
  }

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

    if viewing == nil { SpotlightIndex.update(dashboard) }

    homeSources.dashboardArrived()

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
      do {
        let state = try await client.session()

        if state.authenticated {
          owner = state.owner
        } else {
          leaveLinked(instance)
        }
      } catch let error as VisorError where error.signedOut {
        leaveLinked(instance)
      } catch let error as VisorError where error == .serverOutdated {
        failure = error.message
      } catch {}

      return
    }

    do {
      let state = try await client.session()

      if state.authenticated { owner = state.owner } else { await renewSession() }
    } catch let error as VisorError where error.signedOut {
      await renewSession()
    } catch let error as VisorError where error == .serverOutdated {
      failure = error.message
    } catch {}
  }

  private func leaveLinked(_ instance: LinkMember) {
    group.forget(instance)
    failure = "\(instance.name) signed you out. Open it again from the sidebar."
    switchHome()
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
    show(VisorClient(server: server, cookie: client.cookie, serverFailed: ErrorReporting.serverFailed))
  }

  private func loadPhoto() async {
    ownerPhoto = (try? await client?.profilePhoto()).flatMap(UIImage.init(data:))
  }

  private func loadTools() async {
    if let installed = try? await client?.githubInstalled() { githubInstalled = installed }
  }

  func wake() {
    wakes += 1

    Task { await refresh() }
  }

  func refresh() async {
    live.reconnect()

    async let dashboard: Void = live.refresh()
    async let group: Void = group.load()
    async let models: Void = catalog.models.isEmpty ? catalog.load() : ()
    async let weather: Void = homeSources.loadWeather(self.dashboard)
    async let usage: Void = catalog.loadUsage()

    _ = await (dashboard, group, models, weather, usage)
    await returnToShownInstance()
  }

  /// Comes back to the linked Visor that was on screen last time, as the web does, once the group is
  /// known. A launch that opened a page, like a notification's, stays on this Visor.
  private func returnToShownInstance() async {
    guard !returnedToInstance, let link = group.link else { return }

    returnedToInstance = true

    guard viewing == nil, paths.values.allSatisfy(\.isEmpty),
      let url = UserDefaults.standard.string(forKey: AppPreferences.shownInstance),
      let member = link.others.first(where: { $0.url == url })
    else { return }

    await switchTo(member)
  }

  /// Runs a write the owner asked for on the Visor shown and says what went wrong instead of throwing; nil
  /// when it failed.
  @discardableResult
  func attempt<T>(_ what: String, _ action: (VisorClient) async throws -> T) async -> T? {
    guard let client else { return nil }

    return await attempt(what, on: client, action)
  }

  @discardableResult
  func attempt<T>(_ what: String, on client: VisorClient, _ action: (VisorClient) async throws -> T) async -> T? {
    do {
      return try await action(client)
    } catch {
      if let problem = VisorError.reaching(client.host, failed: error) { failure = "\(what): \(problem.message)" }

      return nil
    }
  }

  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    Task { await attempt(what, action) }
  }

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
      UserDefaults.standard.set(instance.url, forKey: AppPreferences.shownInstance)
      leaveTabs()
      show(linked)
    } catch {
      failure = LinkedGroup.problem(error, instance: instance)
    }
  }

  func switchHome() {
    guard let ownVisor else { return }

    viewing = nil
    UserDefaults.standard.removeObject(forKey: AppPreferences.shownInstance)
    self.ownVisor = nil
    ownURL = nil
    leaveTabs()
    show(ownVisor)
  }

  private func leaveTabs() {
    paths = [:]
    tab = .home
  }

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
      show(routes)

      return
    }

    if viewing?.url == instance.url {
      show(routes)

      return
    }

    Task {
      await switchTo(instance)

      if viewing?.url == instance.url { show(routes) }
    }
  }

  func openLinked(_ item: LinkedItem, on instance: LinkMember) {
    if let waiting = item.remoteWaiting, let there = group.link?.others.first(where: { $0.url == waiting.instance.url })
    {
      path.append(.linked(waiting.chat.key, there))
    } else {
      path.append(.linked(item.key, instance))
    }
  }

  func relayedMember(for link: URL) async -> LinkMember? {
    if group.link == nil { await group.load() }

    return group.link?.member(at: link)
  }

  func openRelayed(_ link: URL) async -> Bool {
    guard let instance = await relayedMember(for: link) else { return false }

    let parts = link.pathComponents.filter { $0 != "/" }

    if parts.count == 2, parts[0] == "chat" {
      if viewing?.url == instance.url || (viewing == nil && instance.url == group.link?.selfURL) {
        path.append(.conversation(parts[1]))
      } else {
        path.append(.linked(parts[1], instance))
      }

      return true
    }

    if parts.count == 3, parts[0] == "rex" {
      openThere([.terminals, .rexTerminal(session: parts[1], block: parts[2])], on: instance)

      return true
    }

    return false
  }
}

extension AppModel {
  func signIn(server: Server, username: String, password: String) async throws {
    switch try await SavedSession.signIn(server: server, username: username, password: password) {
    case .signedIn(let cookie):
      completeSignIn(server: server, cookie: cookie)
    case .twoFactorRequired(let pending):
      signedOutReason = nil
      signInServer = server
      pendingTwoFactor = pending
    }
  }

  func verifyTwoFactor(code: String, isBackupCode: Bool, trustDevice: Bool) async throws {
    guard let pending = pendingTwoFactor else { return }

    let cookie = try await SavedSession.completeTwoFactor(
      pending, code: code, isBackupCode: isBackupCode, trustDevice: trustDevice)

    completeSignIn(server: pending.server, cookie: cookie)
  }

  func cancelTwoFactor() {
    pendingTwoFactor = nil
    signedOutReason = nil
  }

  func signInWithOidc(server: Server, claim: String, codeVerifier: String) async throws {
    let cookie = try await SavedSession.signInWithOidc(server: server, claim: claim, codeVerifier: codeVerifier)

    completeSignIn(server: server, cookie: cookie)
  }

  private func completeSignIn(server: Server, cookie: SessionCookie?) {
    // Signed in somewhere new while signed in here: the Visor before ends only now that this worked.
    if !signedOut { leave(homeClient) }

    changingServer = false
    pendingTwoFactor = nil
    signInServer = nil
    signedOutReason = nil
    connect(VisorClient(server: server, cookie: cookie, serverFailed: ErrorReporting.serverFailed))
  }

  func signOut(reason: String? = nil) {
    signOut(reason: reason, pendingTwoFactor: nil, rememberServer: nil)
  }

  private func signOut(reason: String?, pendingTwoFactor: PendingTwoFactor?, rememberServer: Server?) {
    Notifications.forget()
    self.pendingTwoFactor = pendingTwoFactor
    signInServer = rememberServer
    signedOutReason = reason
    changingServer = false
    SavedSession.forget()
    leave(homeClient)
    signedOut = true
  }

  /// Ends the session on `client`'s Visor and clears what this phone kept from it. The server's
  /// sign-out is best effort: a Visor out of reach never keeps the owner signed in here.
  private func leave(_ client: VisorClient?) {
    // Alerts sealed by the Visor being left no longer open, whether or not it hears the phone go.
    AppGroup.pushKey?.clear()
    Task {
      await Notifications.unregister(from: client)
      try? await client?.signOut()
    }
    AppGroup.save(.empty)
    // A linked Visor being looked at, and the sign-ins to the others, belong to who's signing out.
    viewing = nil
    UserDefaults.standard.removeObject(forKey: AppPreferences.shownInstance)
    ownVisor = nil
    ownURL = nil
    homeName = nil
    group.forget()
    show(nil)
    SpotlightIndex.clear()
    sites.forget()
    TerminalAgents.shared.forget()
    DraftStore.shared.forget()
    Task {
      await EditorWebView.forgetStorage()
      await SiteWebView.forgetStorage()
    }
  }

  /// Sessions last 30 days; this signs in again with the saved password behind Face ID, sending the
  /// saved `trust_device` cookie so 2FA stays silent until it expires. The sign-in runs in a task of
  /// its own: what found the session gone, the dashboard stream or the startup loads, is cancelled
  /// when the app comes back to the front (as it does after Face ID's prompt) or shows another Visor,
  /// and a second finding while it runs waits on the same one. Only a refusal or 2FA signs out.
  func renewSession() async {
    if renewing == nil {
      renewing = Task {
        await signInAgain()
        renewing = nil
      }
    }

    await renewing?.value
  }

  private func signInAgain() async {
    guard let server else {
      signOut(reason: "Your session ended. Sign in again.")

      return
    }

    guard let username = owner?.username ?? SavedSession.username(), let password = SavedSession.password() else {
      signOut(reason: "Your session ended. Sign in again.", pendingTwoFactor: nil, rememberServer: server)

      return
    }

    do {
      let result = try await SavedSession.signIn(server: server, username: username, password: password)

      // The owner signed out or went to another Visor meanwhile, which this sign-in no longer belongs to.
      guard self.server == server else { return }

      switch result {
      case .signedIn(let cookie):
        connect(VisorClient(server: server, cookie: cookie, serverFailed: ErrorReporting.serverFailed))
      case .twoFactorRequired(let pending):
        signOut(
          reason: "Enter your two-factor code to renew your session.",
          pendingTwoFactor: pending,
          rememberServer: server)
      }
    } catch {
      // Only Visor turning the password down, or the account being gone, ends the sign-in. One cut
      // short, or that couldn't reach Visor, keeps the saved password and signs in again the next
      // time the session is found gone, as on waking or reconnecting.
      guard self.server == server, let problem = VisorError.reaching(server.origin.host() ?? "Visor", failed: error)
      else { return }

      guard problem.refused else {
        failure = "Couldn't sign in again: \(problem.message)"

        return
      }

      signOut(
        reason: "Signing in again failed: \(problem.message)",
        pendingTwoFactor: nil,
        rememberServer: server)
    }
  }
}

struct NotSignedIn: LocalizedError {
  var errorDescription: String? { "Sign in to Visor first." }
}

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
