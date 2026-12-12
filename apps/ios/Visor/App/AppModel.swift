import Foundation
import OSLog
import Observation
import SwiftUI
import UIKit
import VisorKit

@Observable
final class AppModel {
  static let shared: AppModel = {
    #if DEBUG
      DemoMode.startFresh()
    #endif

    return AppModel()
  }()

  private static let log = Logger(subsystem: "visor", category: "session")
  private static let shownInstanceKey = AccountDefaults.key("shownInstance")

  let live = LiveDashboard()
  let group = LinkedGroup()
  let presence = Presence()
  let homeSources = HomeSources()
  let sites = SitesStore()
  let catalog = ModelCatalog()
  let rex = RexList()
  let linkedRex = LinkedRexLists()
  let rexReorder = RexReorder()
  let connectivity = Connectivity()
  let reviewDrafts = PullReviewDrafts()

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
  var trustOffer: TrustOffer?
  /// Whether sign-in shows over this signed-in Visor, for another one the owner chose to pair with.
  /// This one stays signed in until that sign-in works.
  private(set) var changingServer = false

  var tab: Place = .home
  var paths: [Place: [Route]] = [:]
  var sidebarOpen = false
  var paletteOpen = false
  var palettePull: CGFloat = 0
  var compose: NewChatRequest?
  var selecting: ConversationList?
  var addingTodo = false
  var pullComment: PullCommentRequest?
  let homeEye = MascotEye()
  var mascot: MascotRequest?
  var panePeek: RexPanePeek?
  var paneMove: RexPaneMover?
  var replying: ReplyRequest?
  var conversationAsk: ConversationAsk?
  var failure: String?
  private(set) var wakes = 0

  private(set) var viewing: LinkMember?
  var returnedToInstance = false
  private(set) var homeName: String?
  var shownInstance: LinkMember? { group.link?.shown(viewing: viewing) }
  @ObservationIgnored private var ownVisor: VisorClient?
  @ObservationIgnored private(set) var ownURL: String?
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
      signedOut: { [weak self] in await self?.sessionEnded() })
    homeSources.attach(client)
    catalog.attach(client)
    rex.attach(client)
    loading?.cancel()

    guard let client else {
      owner = nil
      ownerPhoto = nil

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

  private func dashboardArrived(_ dashboard: Dashboard) {
    connecting = false

    if viewing == nil { SpotlightIndex.shared.update(dashboard) }

    homeSources.dashboardArrived()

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

      if state.authenticated { owner = state.owner } else { await sessionGone(instance) }
    } catch let error as VisorError where error.signedOut {
      await sessionGone(instance)
    } catch let error as VisorError where error == .serverOutdated {
      failure = error.message
    } catch {
      let connection = (error as? VisorError).map { $0.kind == .offline || $0.kind == .unreachable } ?? false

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
    async let terminals: Void = wakeTerminals()

    _ = await (dashboard, group, models, weather, usage, terminals)
  }

  private func returnToShownInstance() async {
    guard !returnedToInstance, let link = group.link else { return }

    returnedToInstance = true

    guard viewing == nil, paths.values.allSatisfy(\.isEmpty),
      let url = UserDefaults.standard.string(forKey: Self.shownInstanceKey),
      let member = link.others.first(where: { $0.url == url })
    else { return }

    do {
      try await open(member)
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
      if let problem = VisorError.reaching(client.host, failed: error) { failure = "\(what): \(problem.message)" }

      return nil
    }
  }

  @discardableResult
  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) -> Task<Void, Never> {
    Task { await attempt(what, action) }
  }
}

extension AppModel {
  func switchTo(_ instance: LinkMember) async {
    do {
      try await open(instance)
    } catch {
      failure = LinkedGroup.problem(error, instance: instance)
    }
  }

  private func open(_ instance: LinkMember) async throws {
    sidebarOpen = false

    if instance.url == group.link?.selfURL, ownVisor == nil { return }

    if instance.url == ownURL { return switchHome() }

    let linked = try await linkedClient(instance)

    if ownVisor == nil {
      ownVisor = client
      ownURL = group.link?.selfURL
      homeName = group.link?.members.first { $0.url == group.link?.selfURL }?.name
    }

    viewing = instance
    UserDefaults.standard.set(instance.url, forKey: Self.shownInstanceKey)
    Self.log.notice(
      "Switched Visor to \(instance.name, privacy: .public) (\(linked.server.origin.absoluteString, privacy: .public))")
    leaveTabs()
    show(linked)
  }

  func switchHome() {
    guard let ownVisor else { return }

    viewing = nil
    UserDefaults.standard.removeObject(forKey: Self.shownInstanceKey)
    Self.log.notice(
      "Switched Visor back to \(self.homeName ?? "home", privacy: .public) (\(ownVisor.server.origin.absoluteString, privacy: .public))"
    )
    self.ownVisor = nil
    ownURL = nil
    leaveTabs()
    show(ownVisor)
  }

  private func leaveTabs() {
    pullComment = nil
    paths = [:]
    tab = .home
  }

  func linkedClient(_ instance: LinkMember) async throws -> VisorClient {
    if let ownVisor, instance.url == ownURL { return ownVisor }

    if let client, instance.url == viewing?.url { return client }

    guard let home = homeClient else { throw NotSignedIn() }

    #if DEBUG
      if let linked = DemoMode.linkedClient {
        group.keep(linked, for: instance)

        return linked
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
      return openConversation(key, on: instance)
    }

    path += row.link?.routes ?? []
  }

  private func openConversation(_ key: String, on instance: LinkMember) {
    if ownVisor != nil, instance.url == ownURL {
      switchHome()
      show([.conversation(key)])

      return
    }

    let member = group.link?.members.first { $0.url == instance.url } ?? instance

    path.append(.linked(key, member))
  }

  func openLinkedConversation(_ key: String, at address: String) async {
    guard let url = URL(string: address), let instance = await relayedMember(for: url) else { return }

    openConversation(key, on: instance)
  }

  func runsClient(at address: String?) async throws -> VisorClient {
    guard let address else { return try ownClient() }

    guard let url = URL(string: address), let instance = await relayedMember(for: url) else { throw NotLinked() }

    return try await linkedClient(instance)
  }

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

    switch DeepLink.fromPath(link.path(percentEncoded: true)) {
    case .chat(let key):
      if let there = paneVisor(instance) {
        path.append(.linked(key, there))
      } else {
        path.append(.conversation(key))
      }
    case .rex(let session, let block):
      path.append(.rexTerminal(session: session, block: block, on: paneVisor(instance)))
    default:
      return false
    }

    return true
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

  func signInWithClaim(server: Server, claim: String, codeVerifier: String) async throws {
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
    AppGroup.pushKey?.clear()
    Task {
      await Notifications.unregister(from: client)
      try? await client?.signOut()
    }
    AppGroup.save(.empty)
    Task { await Surfaces.badge(count: 0) }
    viewing = nil
    AccountDefaults.forget()
    ownVisor = nil
    ownURL = nil
    homeName = nil
    group.forget()
    linkedRex.forget()
    show(nil)
    SpotlightIndex.shared.clear()
    sites.forget()
    TerminalAgents.shared.forget()
    pullComment = nil
    DraftStore.shared.forget()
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
  var instance: LinkMember?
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
