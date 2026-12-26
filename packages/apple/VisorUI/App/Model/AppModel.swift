import Foundation
import OSLog
import Observation
import SwiftUI
import VisorKit

@Observable
final class AppModel {
  static let shared: AppModel = {
    #if DEBUG
      DemoMode.startFresh()
    #endif

    return AppModel()
  }()

  static let log = Log.auth
  static let shownInstanceKey = AccountDefaults.key("shownInstance")

  let live = LiveDashboard()
  let group = LinkedGroup()
  let presence = Presence()
  let homeSources = HomeSources()
  let sites = SitesStore()
  let catalog = ModelCatalog()
  let terminals = Terminals()
  let connectivity = Connectivity()
  let reviewDrafts = PullReviewDrafts()
  let seen = SeenAnswers()
  #if os(macOS)
    let localBackend = LocalBackendState()
  #endif

  private(set) var server: Server?
  private(set) var client: VisorClient?
  private(set) var queries = QueryStore(client: nil, disk: nil)
  private(set) var owner: Owner?
  private(set) var ownerPhoto: PlatformImage?
  /// Whether the GitHub CLI is installed where Visor runs, which GitHub's pages read through. The
  /// dashboard doesn't carry it, so it's read from `/api/tools`; nil until it answers.
  private var githubInstalled: Bool?
  private(set) var connecting = false
  private(set) var signedOut = false
  private(set) var signedOutReason: String?
  private(set) var pendingTwoFactor: PendingTwoFactor?
  private(set) var signInServer: Server?
  var pairing: Server?
  var trustOffer: TrustOffer?
  /// Whether sign-in shows over this signed-in Visor, for another one the owner chose to pair with.
  /// This one stays signed in until that sign-in works.
  private(set) var changingServer = false

  #if os(iOS)
    let panes = PhonePaneStore()
    var navigation: Navigation { panes.focused.navigation }
  #else
    var navigation = Navigation()
  #endif
  var sidebarOpen = false
  var paletteOpen = false
  var palettePull: CGFloat = 0
  var compose: NewChatRequest?
  var selecting: ConversationList?
  var addingTodo = false
  var pullComment: PullCommentRequest?
  let homeEye = MascotEye()
  let start = StartPlace()
  var mascot: MascotRequest?
  var replying: ReplyRequest?
  var conversationAsk: ConversationAsk?
  var failure: String?
  private(set) var wakes = 0

  var viewing: LinkMember?
  var switchingTo: LinkMember?
  var returnedToInstance = false
  var homeName: String?
  var shownInstance: LinkMember? { group.link?.shown(viewing: viewing) }
  @ObservationIgnored var ownVisor: VisorClient?
  @ObservationIgnored var ownURL: String?
  @ObservationIgnored var switchGeneration = 0
  #if os(macOS)
    @ObservationIgnored var savedNavigation: [URL: SavedNavigation] = [:]
  #endif
  @ObservationIgnored private var githubCache: [URL: Bool] = [:]
  @ObservationIgnored private var queryStores: [URL: QueryStore] = [:]
  @ObservationIgnored private var lastDashboard: Dashboard?
  @ObservationIgnored private var loading: Task<Void, Never>?
  @ObservationIgnored private var connectingLimit: Task<Void, Never>?
  @ObservationIgnored private var renewing: Task<Void, Never>?

  init() {
    connectivity.start { [weak self] in self?.wake(onNewNetwork: true) }

    #if DEBUG
      if let server = DemoMode.server {
        let keeping = Task.detached { try SavedSession.keep(server, cookie: nil) }

        Task {
          if case .failure(let error) = await keeping.result { failure = error.localizedDescription }
        }

        connect(VisorClient(server: server, cookie: nil, configuration: DemoMode.configuration))

        #if os(iOS)
          panes.open(DemoMode.panes.map { PaneRoutes.pages($0, app: self) }, among: tabs)
        #endif

        if let link = DemoMode.link { open(link) }

        Surfaces.showDemo()

        return
      }
    #endif

    #if os(macOS)
      startOnMac()
    #else
      if let saved = SavedSession.saved {
        connect(VisorClient(server: saved.server, cookie: saved.cookie, serverFailed: ErrorReporting.serverFailed))
      } else {
        signedOut = true
      }
    #endif
  }

  #if DEBUG
    init(showing client: VisorClient) {
      connect(client)
    }
  #endif

  var tab: Place {
    get { navigation.tab }
    set { navigation.tab = newValue }
  }

  var paths: [Place: [Route]] {
    get { navigation.paths }
    set { navigation.paths = newValue }
  }

  var tabs: [Place] { PlaceStore.shared.bar(reachable) }

  var shownTab: Place { navigation.shown(among: tabs) }

  var path: [Route] {
    get { paths[shownTab] ?? [] }
    set { paths[shownTab] = newValue }
  }

  func show(_ routes: [Route], in place: Navigation? = nil) {
    #if os(iOS)
      if case .conversation(let key)? = routes.last, panes.focusOther(showing: key) {
        sidebarOpen = false
        return
      }
    #endif

    if case .conversation(let key) = routes.last { seen.open(key, in: queries) }

    sidebarOpen = false
    (place ?? navigation).show(routes, among: tabs)
  }

  var dashboard: Dashboard? { live.dashboard }
  var homeCards: [HomeCard] { homeSources.cards(dashboard) }
  var viewsOff: [String] { dashboard?.sidebar?.off ?? [] }
  var dots: Bool { dashboard.map { $0.background == .dots } ?? Appearance.dots }

  func conversation(_ key: String) -> Ticket? { dashboard?.conversation(key) }

  func openFound(_ link: DeepLink) {
    returnedToInstance = true
    switchHome()
    open(link)
  }

  var homeClient: VisorClient? { ownVisor ?? client }

  func ownClient() throws -> VisorClient {
    guard let homeClient else { throw NotSignedIn() }

    return homeClient
  }

  var ownDashboard: Dashboard? { viewing == nil ? dashboard : nil }

  func reachable(_ place: Place) -> Bool {
    (place != .terminal || Terminals.havePlace)
      && place.reachable(
        off: live.rail.off, gh: githubInstalled ?? comingBack(to: .github),
        jira: live.rail.jira ?? comingBack(to: .jira))
  }

  /// A link can come from anywhere, so it only offers its Visor; nothing is fetched or trusted until
  /// the owner says it's theirs.
  func pair(_ link: PairingLink) {
    let current = homeClient?.server ?? signInServer
    let offer = link.offer(against: current)

    guard offer != .sameVisor || signedOut else {
      failure = "This \(ThisDevice.name) already signs in to \(link.origin.host() ?? "that Visor")."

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
        Diagnostics.recordError(error, category: .auth, area: "pairing", context: "accept trust offer")
        failure = error.localizedDescription
      }
    }
  }

  func stopChangingServer() {
    changingServer = false
    pairing = nil
    pendingTwoFactor = nil
  }

  func connect(_ client: VisorClient) {
    connecting = true
    #if os(iOS)
      panes.restore(for: client.server.origin)
    #endif
    show(client)
    connectingLimit?.cancel()
    connectingLimit = Task {
      try? await Task.sleep(for: .seconds(6))

      guard !Task.isCancelled else { return }

      connecting = false
    }
  }

  func show(_ client: VisorClient?) {
    let switched = self.client?.server.origin != client?.server.origin

    self.client = client
    server = client?.server

    if switched {
      Diagnostics.breadcrumb(.auth, "server-switch", data: ["connected": client != nil ? "true" : "false"])
    }
    showQueries(client)
    githubInstalled = client.flatMap { githubCache[$0.server.origin] }
    #if os(macOS)
      BrowserRelayLink.shared.attach(client)
    #endif
    live.follow(
      client.map { _ in queries }, surfaces: viewing == nil,
      arrived: { [weak self] in self?.dashboardArrived($0) },
      noticed: { [weak self] in self?.noticed($0) },
      reached: { [weak self] in self?.group.heard(.group) },
      signedOut: { [weak self] in await self?.sessionEnded() })
    homeSources.attach(queries)
    catalog.attach(client)
    terminals.attach(client)
    loading?.cancel()

    guard let client else {
      owner = nil
      ownerPhoto = nil
      githubCache = [:]

      return
    }

    signedOut = false
    group.follow(client) { [weak self] in await self?.returnToShownInstance() }
    loading = Task {
      await loadSession()
      connecting = false
      await adoptAuthority()
      await withTaskGroup(of: Void.self) { group in
        group.addTask { await self.loadPhoto() }
        group.addTask { await self.loadTools() }
        group.addTask { await self.catalog.load() }
        group.addTask { await self.homeSources.loadWeather(await self.dashboard) }
        group.addTask { await self.catalog.loadUsage() }
      }
    }
  }

  private func noticed(_ event: ServerSentEvent) {
    queries.noticed(event.event)
    if let notice = LinkNotice(event.event) { group.heard(notice) }
    #if os(macOS)
      terminals.harnesses.take(event)
    #endif
  }

  func queries(for client: VisorClient) -> QueryStore {
    let origin = client.server.origin

    if queries.client?.server.origin == origin { return queries }

    let store = queryStores[origin] ?? QueryStore(client: client, disk: QueryDisk.caches(for: origin))

    store.use(client)
    queryStores[origin] = store

    return store
  }

  private func showQueries(_ client: VisorClient?) {
    guard let client else {
      queries.forget()
      queryStores = [:]
      queries = QueryStore(client: nil, disk: nil)
      Task { await QueryDisk.forgetAll() }

      return
    }

    let origin = client.server.origin

    if queries.client?.server.origin != origin {
      lastDashboard = nil

      if let shown = queries.client?.server.origin { queryStores[shown] = queries }

      queries = queryStores[origin] ?? QueryStore(client: client, disk: QueryDisk.caches(for: origin))
    }

    queries.use(client)
  }

  private func dashboardArrived(_ dashboard: Dashboard) {
    connecting = false
    queries.dashboardChanged(from: lastDashboard, to: dashboard)
    lastDashboard = dashboard

    if viewing == nil { Surfaces.index(dashboard) }

    homeSources.dashboardArrived()

    #if os(macOS)
      if let client { AgentBrowserSync.sync(dashboard, client: client, linkedHosts: group.hosts) }
    #endif

    if catalog.models.isEmpty { Task { await catalog.load() } }
  }

  // A session that ended goes the way any other request finding it gone would, once the startup
  // loads, which may be signing in again already, are done.
  func sessionEnded() async {
    await loading?.value
    await loadSession()
  }

  private func loadSession() async {
    guard let client else { return }

    let instance = viewing

    do {
      let state = try await client.session()

      guard state.authenticated else { return await sessionGone(instance) }

      owner = state.owner

      if queries.client === client { await queries.signedIn(as: state.owner?.username ?? "") }
    } catch let error as VisorError where error.signedOut {
      await sessionGone(instance)
    } catch let error as VisorError where error == .serverOutdated {
      failure = error.message
    } catch {
      let connection = (error as? VisorError)?.lostConnection ?? false

      if !connection, !(error is CancellationError) {
        Self.log.error("Session check failed: \(String(describing: error))")
      }
    }
  }

  // A linked instance's session came from a one-time sign-in, never the owner's password, so one
  // that's gone takes the app back to this phone's own Visor.
  private func sessionGone(_ instance: LinkMember?) async {
    if let instance { leaveLinked(instance) } else { await renewSession() }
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

  func reloadProfile() async {
    await loadSession()
    await loadPhoto()
  }

  private func loadPhoto() async {
    ownerPhoto = (try? await client?.profilePhoto()).flatMap { PlatformImage(data: $0) }
  }

  func loadTools() async {
    guard let client else { return }

    if let installed = try? await client.githubInstalled() {
      githubCache[client.server.origin] = installed
      if self.client === client { githubInstalled = installed }
    }
  }

  /// The dashboard and Needs you come with their streams, which open again on another network at once:
  /// one left from the last network looks open until it has been quiet too long.
  func wake(onNewNetwork: Bool = false) {
    wakes += 1

    if onNewNetwork { live.restart() } else { live.wake() }

    Task { await reload() }
  }

  func refresh() async {
    live.reconnect()

    async let dashboard: Void = live.refresh()
    async let rest: Void = reload()

    _ = await (dashboard, rest)
  }

  private func reload() async {
    queries.refetchStale()

    async let group: Void = group.load()
    async let models: Void = catalog.models.isEmpty ? catalog.load() : ()
    async let weather: Void = homeSources.loadWeather(self.dashboard)
    async let usage: Void = catalog.loadUsage()
    async let terminals: Void = self.terminals.wake()

    _ = await (group, models, weather, usage, terminals)
  }

  private func returnToShownInstance() async {
    guard !returnedToInstance, let link = group.link else { return }

    returnedToInstance = true

    guard viewing == nil, !wentSomewhere,
      let url = UserDefaults.standard.string(forKey: Self.shownInstanceKey),
      let member = link.others.first(where: { $0.url == url })
    else { return }

    do {
      try await openInstance(member)
    } catch {
      Self.log.notice("Couldn't return to the linked instance: \(String(describing: error))")
    }
  }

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
      if let problem = VisorError.reaching(client.host, failed: error) {
        Log.network.error("action failed kind=\(Log.errorType(problem), privacy: .public)")
        failure = "\(what): \(problem.message)"
      }

      return nil
    }
  }

  @discardableResult
  func attempt<T>(_ what: String, _ mutation: Mutation<T>) async -> T? {
    do {
      return try await queries.mutate(mutation)
    } catch {
      if let problem = VisorError.reaching(client?.host ?? "Visor", failed: error) {
        Log.network.error("mutation failed kind=\(Log.errorType(problem), privacy: .public)")
        failure = "\(what): \(problem.message)"
      }

      return nil
    }
  }

  @discardableResult
  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) -> Task<Void, Never> {
    Task { await attempt(what, action) }
  }
}

extension AppModel {
  func signIn(server: Server, username: String, password: String) async throws {
    Diagnostics.breadcrumb(.auth, "sign-in", data: ["method": "password"])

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

    Diagnostics.breadcrumb(.auth, "sign-in", data: ["method": isBackupCode ? "backup-code" : "totp"])

    let cookie = try await SavedSession.completeTwoFactor(
      pending, code: code, isBackupCode: isBackupCode, trustDevice: trustDevice)

    completeSignIn(server: pending.server, cookie: cookie)
  }

  func cancelTwoFactor() {
    pendingTwoFactor = nil
    signedOutReason = nil
  }

  func signInWithClaim(server: Server, claim: String, codeVerifier: String) async throws {
    Diagnostics.breadcrumb(.auth, "sign-in", data: ["method": "claim"])

    let cookie = try await SavedSession.signInWithClaim(server: server, claim: claim, codeVerifier: codeVerifier)

    completeSignIn(server: server, cookie: cookie)
  }

  private func completeSignIn(server: Server, cookie: SessionCookie?) {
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
    Diagnostics.breadcrumb(.auth, "sign-out", data: ["hasReason": reason != nil ? "true" : "false"])
    #if os(macOS)
      localBackend.reset()
    #endif
    Surfaces.signedOut()
    self.pendingTwoFactor = pendingTwoFactor
    signInServer = rememberServer
    signedOutReason = reason
    changingServer = false
    SavedSession.forget()
    leave(homeClient)
    signedOut = true
  }

  #if os(macOS)
    func startSignedOut(at server: Server? = nil) {
      signInServer = server
      signedOutReason = nil
      signedOut = true
    }

    func connectLocal(server: Server, cookie: SessionCookie) {
      Diagnostics.breadcrumb(.auth, "sign-in", data: ["method": "local"])
      changingServer = false
      pendingTwoFactor = nil
      signInServer = nil
      signedOutReason = nil
      signedOut = false
      connect(VisorClient(server: server, cookie: cookie, serverFailed: ErrorReporting.serverFailed))
    }

    func signOutForLocalPassword(reason: String, server: Server) {
      signOut(reason: reason, pendingTwoFactor: nil, rememberServer: server)
    }

    func disconnectForLocalFailure(_ problem: LocalBackendFailure) {
      show(nil)
      localBackend.fail(problem)
    }
  #endif

  /// Ends the session on `client`'s Visor and clears what this phone kept from it. The server's
  /// sign-out is best effort: a Visor out of reach never keeps the owner signed in here.
  private func leave(_ client: VisorClient?) {
    Surfaces.leave()
    Task {
      await Surfaces.unregister(from: client)
      try? await client?.signOut()
    }
    viewing = nil
    switchingTo = nil
    switchGeneration += 1
    AccountDefaults.forget()
    #if os(iOS)
      panes.forget()
    #else
      savedNavigation = [:]
    #endif
    ownVisor = nil
    ownURL = nil
    homeName = nil
    group.forget()
    show(nil)
    sites.forget()
    terminals.forget()
    pullComment = nil
    DraftStore.shared.forget()
    WaitingSnippets.shared.forget()
    RecentChats.shared.forget()
    reviewDrafts.forget()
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
      Diagnostics.breadcrumb(.auth, "renew")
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

    #if os(macOS)
      if server.isLoopback, LocalBackend.canLaunch {
        await renewLocalBackend(for: server)

        return
      }
    #endif

    guard let username = owner?.username ?? SavedSession.username(), let password = SavedSession.password() else {
      signOut(reason: "Your session ended. Sign in again.", pendingTwoFactor: nil, rememberServer: server)

      return
    }

    do {
      let result = try await SavedSession.signIn(server: server, username: username, password: password)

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

struct NotLinked: LocalizedError {
  var errorDescription: String? { "That Visor is no longer linked to this one." }
}

struct NewChatRequest: Equatable {
  var directory: Project?
  var general = false
  var instance: LinkMember?
  var link: LinkChoice?
  var text: String?

  var page: String? {
    #if os(macOS)
      instance == nil ? directory?.path : nil
    #else
      nil
    #endif
  }
}

struct ConversationAsk: Equatable {
  enum What: Equatable {
    case prompt(ConversationPrompt)
    case git
  }

  let key: String
  let what: What
  // swiftlint:disable:next unused_declaration - the synthesized == compares it, so each request is a new one
  let ask = UUID()
}

struct ReplyRequest: Equatable {
  let key: String
  // swiftlint:disable:next unused_declaration - the synthesized == compares it, so each request is a new one
  let ask = UUID()
}
