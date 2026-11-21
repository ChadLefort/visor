import Foundation
import Observation
import SwiftUI
import UIKit
import VisorKit

/// Who's signed in, from `GET /api/session`.
nonisolated struct Owner: Decodable, Hashable {
  let username: String
  let name: String

  var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
  var initials: String { name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined() }
}

nonisolated private struct SessionState: Decodable {
  let authenticated: Bool
  let owner: Owner?
}

enum Route: Hashable {
  case conversation(String)
  /// A conversation on another Visor in the owner's linked group.
  case linked(String, LinkMember)
  /// A shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case terminal(String)
  /// The terminals the phone can open.
  case terminals
  case rexTerminal(session: String, block: String, label: String)
  case needsYou
  case archived
  case chats
  case todos
  case calendar
  case code
  case work
  /// A folder's files, and one file in it with its git state.
  case folder(CodeFolder)
  case file(CodeFolder, String, String?)
  /// The Jira board, and an issue on it by its key.
  case jira
  case jiraIssue(String)
  /// The owner's pull requests and runs, a pull request, its files, and an Actions run, by repository.
  case github
  case pull(String, Int)
  case pullFiles(String, Int)
  case run(String, Int)
  case settings
  case customizeHome
  case servers
  /// A Beszel system's charts, by its id and name.
  case server(String, String)
  /// A file in the web app's editor.
  case editor(CodeFolder, String)
  case sidebarSettings
}

/// The app's connection to Visor and the dashboard it streams, shared by every screen.
@Observable
final class AppModel {
  /// The one model, which intents from widgets, controls and notifications reach.
  static let shared = AppModel()

  private(set) var server: Server?
  private(set) var client: VisorClient?
  private(set) var owner: Owner?
  /// The owner's profile photo, as Settings in Visor took it; nil shows their initials.
  private(set) var ownerPhoto: UIImage?
  private(set) var dashboard: Dashboard?
  /// Needs you as the server lists it, with its wording and actions.
  private(set) var needs = Needs()
  /// The models the pickers offer, and the one new chats start on.
  private(set) var models: [ModelOption] = []
  private(set) var defaultModel: ModelOption?
  /// Each provider's account limits, for Home's usage ring.
  private(set) var usage: [ProviderUsage] = []
  /// Home Assistant's forecast, Beszel's systems and the rest of today, for Home's cards that show them.
  private(set) var forecast: Forecast?
  private(set) var servers: ServersOverview?
  private(set) var today: [Occurrence] = []
  // Cards just saved here, shown until the dashboard brings them back.
  private var savedHome: (cards: [HomeCard], at: Date)?

  /// Home Assistant's weather now, while it's set up.
  private(set) var weather: HomeWeather?
  /// Whether the GitHub CLI is installed where Visor runs, which GitHub's pages read through. The
  /// dashboard doesn't carry it, so it's read from `/api/tools`; nil until it answers.
  private(set) var githubInstalled: Bool?
  private(set) var streamStatus: StreamStatus = .connecting
  /// Set when the session ended and the owner needs to sign in again.
  private(set) var signedOut = false
  /// Why the owner is back at sign-in, when it wasn't their choice.
  private(set) var signedOutReason: String?
  /// What this version couldn't read from the server, shown rather than leaving Home blank.
  private(set) var problem: String?

  /// Where the one navigation stack stands, Home at its root.
  var path: [Route] = []
  /// Whether the sidebar is pulled out over Home.
  var sidebarOpen = false
  /// Whether the command palette is up, over whatever screen is showing.
  var paletteOpen = false
  /// A new chat the palette asked Home's composer to start, perhaps in a project.
  var compose: NewChatRequest?
  /// The owner's linked group, and what each other instance has on now, as the web's sidebar shows them.
  private(set) var link: LinkView?
  private(set) var linkedNow: [LinkedNow] = []
  /// A session on each linked instance this phone has opened something on, by its address.
  @ObservationIgnored private var linkedClients: [String: VisorClient] = [:]
  /// The linked instance the whole app shows, as the web switches to one; nil for this phone's own Visor.
  private(set) var viewing: LinkMember?
  /// This phone's own Visor while another is shown: its sign-in, push and presence stay there.
  @ObservationIgnored private var home: VisorClient?
  /// This phone's own Visor's name and address in the group, for the way back.
  private(set) var homeName: String?
  @ObservationIgnored private var homeURL: String?
  @ObservationIgnored private var linkedPoll: Task<Void, Never>?
  var sentinelOpen = false
  var failure: String?

  private var stream: LiveStream?

  private static let serverKey = "server"
  private static let cookieAccount = "session"
  private static let passwordAccount = "password"

  init() {
    #if DEBUG
      // Screenshots and UI checks start signed in to the demo: `-VisorServer http://127.0.0.1:3142`.
      if let address = UserDefaults.standard.string(forKey: "VisorServer"), let server = Server.parse(address) {
        connect(server, cookie: nil)

        if let link = UserDefaults.standard.string(forKey: "VisorOpen"), let url = URL(string: link) { open(url) }

        #if DEBUG
          if UserDefaults.standard.bool(forKey: "VisorQuickAskDemo") { QuickAsk.shared.demo() }
        #endif

        return
      }
    #endif

    if let data = UserDefaults.standard.data(forKey: Self.serverKey),
      let server = try? JSONDecoder().decode(Server.self, from: data)
    {
      let cookie = Keychain.read(Self.cookieAccount).flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) }

      connect(server, cookie: cookie)
    } else {
      signedOut = true
    }
  }

  var needRows: [NeedRow] { needs.rows }

  @ObservationIgnored private var needsRefresh: Task<Void, Never>?

  /// Reads Needs you again soon after the dashboard moves, and once a minute for what time brings,
  /// like an event starting.
  func refreshNeeds(after delay: Duration = .milliseconds(300)) {
    needsRefresh?.cancel()
    needsRefresh = Task {
      try? await Task.sleep(for: delay)

      guard !Task.isCancelled, let client else { return }

      var parts = URLComponents()

      parts.path = "/api/needs"
      parts.queryItems = [URLQueryItem(name: "timeZone", value: TimeZone.current.identifier)]

      if let read = try? await client.get(parts.string ?? "/api/needs", as: Needs.self) {
        needs = read
        Surfaces.update(needs: read, dashboard: dashboard)
      }
    }
  }

  /// Does what a Needs you row's action says.
  func act(_ action: NeedRow.Action, on row: NeedRow) {
    switch action.id {
    case "approve":
      if let key = row.conversation { approve(key) }
    case "snooze":
      if let key = row.conversation { snooze(key, until: .now.addingTimeInterval(3600)) }
    case "dismiss":
      if let dismissal = action.dismissal {
        perform { try await $0.send("/api/needs/dismissals", ["add": JSONValue.array([dismissal])]) }
      }
    default:
      if action.id.hasPrefix("reply:"), let key = row.conversation, let answer = action.answer {
        let body = OutgoingMessage(content: answer, images: nil, requestId: UUID().uuidString)

        perform { try await $0.send(Self.path(key, "messages"), body) }
      }
    }

    refreshNeeds(after: .milliseconds(600))
  }

  func conversation(_ key: String) -> Ticket? { dashboard?.conversation(key) }

  // MARK: Signing in

  /// Checks the server, signing in with a password unless it trusts this device already, like
  /// the demo on loopback.
  func signIn(server: Server, username: String, password: String) async throws {
    let probe = VisorClient(server: server, cookie: nil)
    let state: SessionState = try await probe.get("/api/session")
    var cookie: SessionCookie?

    if !state.authenticated {
      cookie = try await probe.signIn(username: username, password: password)
      Keychain.write(try JSONEncoder().encode(cookie), for: Self.cookieAccount)
      Keychain.write(Data(password.utf8), for: Self.passwordAccount, protected: true)
    }

    UserDefaults.standard.set(try JSONEncoder().encode(server), forKey: Self.serverKey)
    signedOutReason = nil
    connect(server, cookie: cookie)
  }

  func signOut(reason: String? = nil) {
    signedOutReason = reason
    stream?.stop()
    stream = nil
    client = nil
    dashboard = nil
    owner = nil
    Keychain.delete(Self.cookieAccount)
    Keychain.delete(Self.passwordAccount)
    signedOut = true
  }

  private func connect(_ server: Server, cookie: SessionCookie?) {
    attach(VisorClient(server: server, cookie: cookie))
  }

  /// Draws everything from one Visor: the one signed in to, or a linked one switched to.
  private func attach(_ client: VisorClient) {
    stream?.stop()
    self.server = client.server
    self.client = client
    dashboard = nil
    needs = Needs()
    forecast = nil
    servers = nil
    today = []
    savedHome = nil
    models = []
    linkedNow = []
    githubInstalled = nil
    signedOut = false

    Task {
      await loadSession()
      await loadPhoto()
      await loadTools()
      await loadModels()
      await loadWeather()
      await loadUsage()
    }

    followLinked()

    let stream = LiveStream(client: client, path: "/api/events")

    stream.start(
      status: { [weak self] status in await MainActor.run { self?.streamStatus = status } },
      handle: { [weak self] event in
        guard event.event == "dashboard" else { return }

        do {
          let dashboard = try JSONDecoder().decode(Dashboard.self, from: Data(event.data.utf8))

          await MainActor.run {
            self?.dashboard = dashboard
            self?.problem = nil
            Surfaces.update(needs: self?.needs ?? Needs(), dashboard: dashboard)
            Appearance.update(dashboard)
            self?.refreshNeeds()

            // A list that failed to load, while the server restarted say, is read again once it answers.
            if self?.models.isEmpty == true { Task { await self?.loadModels() } }
          }
        } catch let error as DecodingError {
          await MainActor.run {
            self?.problem = "This version of the app can't read Visor's dashboard (\(error.summary))."
          }
        } catch {}
      })
    self.stream = stream
  }

  private func loadSession() async {
    guard let client else { return }

    // A linked instance's session came from a one-time sign-in, never the owner's password, so one
    // that's gone takes the app back to this phone's own Visor.
    if let instance = viewing {
      let state: SessionState? = try? await client.get("/api/session")

      if state?.authenticated != true {
        forgetLinked(instance)
        failure = "\(instance.name) signed you out. Open it again from the sidebar."
        switchHome()
      } else {
        owner = state?.owner
      }

      return
    }

    do {
      let state: SessionState = try await client.get("/api/session")

      if state.authenticated { owner = state.owner } else { await renewSession() }
    } catch let error as VisorError where error.signedOut {
      await renewSession()
    } catch {}
  }

  /// Home's cards as Customize Home saved them, here or on the desktop.
  var homeCards: [HomeCard] {
    if let savedHome, Date().timeIntervalSince(savedHome.at) < 30 { return savedHome.cards }

    return HomeCard.cards(dashboard?.home?.cards)
  }

  /// Saves Home's cards; nil puts back the default cards.
  func saveHome(_ cards: [HomeCard]?) async {
    savedHome = (cards ?? HomeCard.defaults, .now)

    let store = SettingsStore()

    await store.load(client)
    await store.save(
      client, now: cards.map { ["homeCards": .array($0.map(\.json))] } ?? [:], remove: cards == nil ? ["homeCards"] : []
    )

    if let problem = store.failure {
      savedHome = nil
      failure = "Couldn't save Home: \(problem)"
    }
  }

  /// What Home's cards read beside the dashboard: only what the cards on it show.
  func loadHomeSources() async {
    guard let client else { return }

    let kinds = Set(homeCards.map(\.kind))

    #if DEBUG
      // Tours draw the weather cards without a Home Assistant forecast: `-VisorFakeForecast YES`.
      if UserDefaults.standard.bool(forKey: "VisorFakeForecast") {
        forecast = try? JSONDecoder().decode(Forecast.self, from: Data(Self.sampleForecast.utf8))
      }
    #endif

    if kinds.contains(.weather), dashboard?.homeAssistant?.connected == true, forecast == nil {
      nonisolated struct Reading: Decodable { let forecast: Forecast? }

      forecast = (try? await client.get("/api/home-assistant/forecast", as: Reading.self))?.forecast
    }

    if kinds.contains(.server) || kinds.contains(.containers) { await loadServers() }

    if kinds.contains(.today) {
      let start = Calendar.current.startOfDay(for: .now)
      let end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? .now
      let zone = TimeZone.current.identifier.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "UTC"
      let path =
        "/api/calendar/sources?start=\(CalendarView.date(start))&end=\(CalendarView.date(end))&timeZone=\(zone)"

      if let sources = try? await client.get(path, as: CalendarSources.self) {
        today = Occurrence.all(sources).filter { $0.on(start) && ($0.allDay || $0.end > .now) }
      }
    }
  }

  #if DEBUG
    static let sampleForecast =
      #"{"now":{"temperature":62.4,"unit":"°F","condition":"partlycloudy","apparent":60,"humidity":54,"windSpeed":9,"windUnit":"mph","uv":3},"hourly":[{"at":"2026-11-21T09:00:00.000Z","temperature":62,"condition":"partlycloudy","precipitation":0},{"at":"2026-11-21T10:00:00.000Z","temperature":61,"condition":"partlycloudy","precipitation":8},{"at":"2026-11-21T11:00:00.000Z","temperature":60,"condition":"partlycloudy","precipitation":16},{"at":"2026-11-21T12:00:00.000Z","temperature":59,"condition":"partlycloudy","precipitation":24},{"at":"2026-11-21T13:00:00.000Z","temperature":58,"condition":"rainy","precipitation":32},{"at":"2026-11-21T14:00:00.000Z","temperature":57,"condition":"rainy","precipitation":40},{"at":"2026-11-21T15:00:00.000Z","temperature":56,"condition":"rainy","precipitation":48},{"at":"2026-11-21T16:00:00.000Z","temperature":55,"condition":"rainy","precipitation":56},{"at":"2026-11-21T17:00:00.000Z","temperature":54,"condition":"rainy","precipitation":64},{"at":"2026-11-21T18:00:00.000Z","temperature":53,"condition":"rainy","precipitation":72},{"at":"2026-11-21T19:00:00.000Z","temperature":52,"condition":"rainy","precipitation":80},{"at":"2026-11-21T20:00:00.000Z","temperature":51,"condition":"rainy","precipitation":88}],"daily":[{"date":"2026-11-21","high":64,"low":48,"condition":"cloudy","precipitation":0},{"date":"2026-11-22","high":65,"low":49,"condition":"sunny","precipitation":10},{"date":"2026-11-23","high":66,"low":50,"condition":"sunny","precipitation":20},{"date":"2026-11-24","high":67,"low":51,"condition":"cloudy","precipitation":30},{"date":"2026-11-25","high":68,"low":52,"condition":"sunny","precipitation":40},{"date":"2026-11-26","high":69,"low":53,"condition":"sunny","precipitation":50},{"date":"2026-11-27","high":70,"low":54,"condition":"cloudy","precipitation":60}]}"#
  #endif

  func loadServers() async {
    servers = try? await client?.get("/api/servers?range=1h", as: ServersOverview.self)
  }

  /// The owner's photo from `/api/profile/photo`, which answers 404 until one's set.
  func loadPhoto() async {
    ownerPhoto = (try? await client?.download("/api/profile/photo")).flatMap(UIImage.init(data:))
  }
  func loadTools() async {
    nonisolated struct Tools: Decodable { let gh: Bool }

    if let tools = try? await client?.get("/api/tools", as: Tools.self) { githubInstalled = tools.gh }
  }

  /// Jira shows once its API token is set, as the web's rail has it, unless Settings turned it off.
  var jiraShown: Bool { dashboard?.jira?.panel == true && !(dashboard?.sidebar?.off ?? []).contains("jira") }

  /// GitHub shows where gh is installed, unless Settings turned it off.
  var githubShown: Bool { githubInstalled == true && !(dashboard?.sidebar?.off ?? []).contains("github") }

  /// Whether a place has what it reads here: Jira its API token, GitHub the GitHub CLI.
  func available(_ place: Place) -> Bool {
    switch place {
    case .jira: jiraShown
    case .github: githubShown
    default: true
    }
  }

  func loadUsage() async {
    usage = (try? await client?.get("/api/usage", as: [ProviderUsage].self)) ?? usage
  }

  /// The limits of the provider new chats start on.
  var defaultUsage: ProviderUsage? {
    usage.first { $0.providerId == defaultModel?.provider } ?? usage.first { $0.primary != nil }
  }

  /// Reads the weather; the server reads Home Assistant at most every ten minutes.
  func loadWeather() async {
    nonisolated struct Reading: Decodable { let weather: HomeWeather? }

    guard dashboard?.homeAssistant != nil || dashboard == nil, let client else { return }

    weather = (try? await client.get("/api/home-assistant/weather", as: Reading.self))?.weather
  }

  /// Why the model list is empty, when reading it failed.
  private(set) var modelsProblem: String?
  private(set) var loadingModels = false

  func loadModels() async {
    guard let client else { return }

    nonisolated struct Catalog: Decodable { let models: [ModelOption] }
    nonisolated struct Saved: Decodable {
      struct Values: Decodable {
        let provider: String?
        let model: String?
      }

      let settings: Values
    }

    guard !loadingModels else { return }

    loadingModels = true

    defer { loadingModels = false }

    let catalog: Catalog

    do {
      catalog = try await client.get("/api/models/available", as: Catalog.self)
      modelsProblem = nil
    } catch let error as DecodingError {
      modelsProblem = "This version of the app can't read Visor's models (\(error.summary))."

      return
    } catch {
      modelsProblem = "Couldn't load models: \(error.localizedDescription)"

      return
    }

    models = catalog.models

    let saved = try? await client.get("/api/settings", as: Saved.self)

    defaultModel =
      catalog.models.first { $0.provider == saved?.settings.provider && $0.id == saved?.settings.model }
      ?? catalog.models.first
  }

  /// Sessions last 30 days; this signs in again with the saved password, behind Face ID.
  private func renewSession() async {
    var known = owner

    if known == nil, let server {
      known = (try? await VisorClient(server: server, cookie: nil).get("/api/session", as: SessionState.self))?.owner
    }

    guard
      let server, let owner = known,
      let password = Keychain.read(Self.passwordAccount, prompt: "Sign in to Visor again").map({
        String(decoding: $0, as: UTF8.self)
      })
    else {
      signOut(reason: "Your session ended. Sign in again.")

      return
    }

    do {
      try await signIn(server: server, username: owner.username, password: password)
    } catch {
      signOut(reason: "Signing in again failed: \(error.localizedDescription)")
    }
  }

  /// Back in front, or the network changed: a quiet stream reopens at once.
  func wake() {
    stream?.reconnect()
    Task { await loadLinked() }
    Task {
      if models.isEmpty { await loadModels() }
      await loadWeather()
      await loadUsage()
    }
    refreshNeeds(after: .zero)
  }

  // MARK: Actions

  /// Runs a write, showing what went wrong instead of throwing. A quiet one is something the app sends on
  /// its own, like a push token, which an older server may not take and the owner can't act on.
  func perform(
    quietly: Bool = false, onHome: Bool = false, _ action: @escaping (VisorClient) async throws -> Void
  ) {
    guard let client = onHome ? homeClient : client else { return }

    Task {
      do {
        try await action(client)
      } catch {
        if !quietly { failure = error.localizedDescription }
      }
    }
  }

  /// Approves and waits, for an intent that must finish before it returns.
  func approveNow(_ key: String) async {
    try? await client?.send(Self.path(key, "approve"))
  }

  func stopNow(_ key: String) async {
    try? await client?.send(Self.path(key, "stop"))
  }

  func approve(_ key: String) {
    perform { try await $0.send(Self.path(key, "approve")) }
  }

  func stop(_ key: String) {
    perform { try await $0.send(Self.path(key, "stop")) }
  }

  func snooze(_ key: String, until: Date) {
    perform { try await $0.send("/api/conversations/snooze", ["key": key, "until": ISO8601.string(until)]) }
  }

  /// Wakes a snoozed conversation now.
  func unsnooze(_ key: String) {
    perform { try await $0.send("/api/conversations/snooze", ["key": JSONValue.string(key), "seconds": .null]) }
  }

  func pin(_ key: String, _ pinned: Bool) {
    perform {
      try await $0.send(
        "/api/pins",
        ["pin": JSONValue.object(["kind": .string("item"), "key": .string(key)]), "pinned": .bool(pinned)])
    }
  }

  func rename(_ key: String, to title: String) {
    perform { try await $0.send(Self.path(key, "title"), ["title": title]) }
  }

  /// Stops a conversation and takes it out of the lists, as the web's Remove chat does.
  func remove(_ key: String) {
    perform { try await $0.send(Self.path(key, "remove")) }
  }

  func archive(_ key: String, _ archived: Bool = true) {
    perform { try await $0.send("/api/conversations/archive", ArchiveRequest(key: key, archived: archived)) }
  }

  /// Starts a chat and gives its key, to open it.
  func newChat(_ input: NewChat) async throws -> String {
    guard let client else { throw VisorError(status: 0, message: "Not connected.") }

    let started: StartedChat = try await client.post("/api/chats", input)

    return started.key
  }

  /// A pairing in progress: the server and its CA, waiting for the owner's sign-in.
  var pairing: Server?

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

  /// Opens what a `visor://` link names: a tab, a conversation, Needs you or Sentinel. Widgets,
  /// notifications and the Action button open the app through these.
  func open(_ url: URL) {
    guard url.scheme == "visor" else { return }

    let parts = url.pathComponents.filter { $0 != "/" }

    if let link = PairingLink(url) {
      pair(link)

      return
    }

    switch url.host() {
    case "home": path = []
    case "needs": path = [.needsYou]
    case "chats": path = [.chats]
    case "chat":
      guard let key = parts.first else { return }

      path = [.conversation(key)]
    case "terminal": path = [.terminal(parts.first ?? "home")]
    case "terminals": path = [.terminals]
    case "rex":
      guard parts.count == 2 else { return }

      path = [.terminals, .rexTerminal(session: parts[0], block: parts[1], label: "Rex")]
    case "settings": path = [.settings]
    case "todos": path = [.todos]
    case "calendar": path = [.calendar]
    case "code": path = [.code]
    case "work": path = [.work]
    case "jira": path = [.jira] + (parts.first.map { [.jiraIssue($0)] } ?? [])
    case "github":
      // visor://github/<owner>/<repo>/pull/<number> or …/runs/<id>, as the web's paths name them.
      if parts.count == 4, let number = Int(parts[3]) {
        let repository = "\(parts[0])/\(parts[1])"

        path = [.github, parts[2] == "runs" ? .run(repository, number) : .pull(repository, number)]
      } else {
        path = [.github]
      }
    case "search": paletteOpen = true
    case "editor":
      // `visor://editor?folder=<path>&file=<path>`: a file in the editor.
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []

      if let folder = items.first(where: { $0.name == "folder" })?.value,
        let file = items.first(where: { $0.name == "file" })?.value
      {
        path.append(.editor(CodeFolder(path: folder, name: (folder as NSString).lastPathComponent), file))
      }
    case "sentinel":
      // The island's tap: the full voice view takes over the mic.
      QuickAsk.shared.stop()
      sentinelOpen = true
    default: break
    }
  }

  // MARK: Todos

  func addTodo(_ title: String) {
    perform { try await $0.send("/api/todos", ["title": title, "notes": ""]) }
  }

  /// Completes an open todo or reopens a done one, at the revision the list shows.
  func toggle(_ todo: OwnerTodo) {
    perform {
      try await $0.send("/api/todos/\(todo.id)/\(todo.done ? "reopen" : "complete")", ["revision": todo.revision])
    }
  }

  func delete(_ todo: OwnerTodo) {
    perform { try await $0.send("/api/todos/\(todo.id)/delete", ["revision": todo.revision]) }
  }

  /// Saves a todo's title, notes and due date, keeping what the phone doesn't edit as it was.
  func edit(_ todo: OwnerTodo, title: String, notes: String, due: Date?) {
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)), "notes": .string(notes),
      "revision": .number(Double(todo.revision)),
    ]

    if let due {
      body["dueAt"] = .string(ISO8601.string(due))
      body["timeZone"] = .string(todo.timeZone ?? TimeZone.current.identifier)
    }

    // A repeating todo needs its date, so it keeps its schedule only while it has one.
    if let schedule = todo.schedule, due != nil { body["repeat"] = schedule }

    if let keys = todo.conversationKeys { body["conversationKeys"] = .array(keys.map(JSONValue.string)) }

    if let urls = todo.urls { body["urls"] = .array(urls.map(JSONValue.string)) }

    if let ticket = todo.ticket { body["ticket"] = .string(ticket) }

    if let project = todo.project { body["project"] = .string(project) }

    perform { try await $0.send("/api/todos/\(todo.id)/edit", body) }
  }

  /// Starts Visor on a todo and answers the conversation its work is in.
  func start(_ todo: OwnerTodo) async -> String? {
    nonisolated struct Started: Decodable { let key: String? }

    do {
      let started: Started? = try await client?.post(
        "/api/todos/\(todo.id)/start", ["revision": JSONValue.number(Double(todo.revision)), "action": .string("run")])

      return started?.key
    } catch {
      failure = error.localizedDescription

      return nil
    }
  }

  /// Starts Visor's staged workflow on an assigned Jira ticket, as the web's Start does, and answers
  /// the ticket's key to open.
  func startJira(_ key: String, runtime: String) async -> String? {
    nonisolated struct Started: Decodable { let key: String }

    do {
      let started: Started? = try await client?.post(
        "/api/jira/\(key)/start", ["workspaceRuntime": runtime])

      return started?.key
    } catch {
      failure = error.localizedDescription

      return nil
    }
  }

  // MARK: Linked instances

  /// Reads the group and what's on now every 15 seconds, as the web does, while signed in.
  private func followLinked() {
    linkedPoll?.cancel()
    linkedPoll = Task { [weak self] in
      while !Task.isCancelled {
        await self?.loadLinked()
        try? await Task.sleep(for: .seconds(15))
      }
    }
  }

  func loadLinked() async {
    guard let client else { return }

    if let view = try? await client.get("/api/link", as: LinkView.self) { link = view }

    guard link?.linked == true else {
      linkedNow = []

      return
    }

    if let now = try? await client.get("/api/link/now", as: [LinkedNow].self) { linkedNow = now }
  }

  /// What a linked instance has on now, and whether it answered.
  func linked(_ instance: LinkMember) -> LinkedNow? { linkedNow.first { $0.instance.url == instance.url } }

  /// The client of this phone's own Visor, whichever one the app shows.
  var homeClient: VisorClient? { home ?? client }

  /// Shows a linked instance across the whole app, as the web's instance switcher does; this phone's
  /// own Visor shows again with `switchHome`.
  func switchTo(_ instance: LinkMember) async {
    sidebarOpen = false

    if instance.url == link?.selfURL, home == nil { return }

    if let home, instance.url == homeURL { return switchHome(home) }

    do {
      let linked = try await linkedClient(instance)

      if home == nil {
        home = client
        homeURL = link?.selfURL
        homeName = link?.members.first { $0.url == link?.selfURL }?.name
      }

      viewing = instance
      path = []
      attach(linked)
    } catch {
      failure = Self.linkedProblem(error, instance: instance)
    }
  }

  func switchHome() {
    if let home { switchHome(home) }
  }

  /// Opens what a Needs you row is about: its conversation here or on the instance it lives on, or
  /// the calendar or todos for a meeting or a todo.
  func openNeed(_ row: NeedRow) {
    if let key = row.conversation { return path.append(.conversation(key)) }

    if let instance = row.instance, let key = row.linkedKey {
      // A conversation on this phone's own Visor while another instance is shown: back home to it.
      if let home, instance.url == homeURL {
        switchHome(home)
        path = [.conversation(key)]

        return
      }

      let member = link?.members.first { $0.url == instance.url } ?? LinkMember(url: instance.url, name: instance.name)

      return path.append(.linked(key, member))
    }

    switch row.kind {
    case "event": path.append(.calendar)
    case "todo": path.append(.todos)
    default: break
    }
  }

  private func switchHome(_ client: VisorClient) {
    viewing = nil
    home = nil
    homeURL = nil
    path = []
    attach(client)
  }

  /// A session on a linked instance: this phone's own Visor asks it for a one-time sign-in, which the
  /// phone redeems there for its own cookie, as the web does when it switches instance.
  func linkedClient(_ instance: LinkMember) async throws -> VisorClient {
    if let known = linkedClients[instance.url] { return known }

    #if DEBUG
      // Tours stand the demo in for its linked member, which has no server of its own:
      // `-VisorFakeLinked YES`.
      if UserDefaults.standard.bool(forKey: "VisorFakeLinked"), let client = homeClient {
        linkedClients[instance.url] = client

        return client
      }
    #endif

    // The instance on screen, or this phone's own while another is shown, needs no link sign-in.
    if let home, instance.url == homeURL { return home }

    if let client, instance.url == viewing?.url { return client }

    guard let client = homeClient else { throw VisorError(status: 401, message: "Sign in to Visor first.") }

    let server = client.server

    nonisolated struct Claim: Decodable { let url: String }

    let claim: Claim = try await client.post("/api/link/sign-in", ["url": instance.url, "next": "/"])

    guard let address = URL(string: claim.url), let origin = Server.parse(instance.url, authority: server.authority)
    else { throw VisorError(status: 502, message: "\(instance.name) gave an address the app can't read.") }

    let cookie = try await VisorClient(server: origin, cookie: nil).redeem(address)
    let linked = VisorClient(server: origin, cookie: cookie)

    linkedClients[instance.url] = linked

    return linked
  }

  /// Forgets a linked session that stopped working, so the next open signs in there again.
  func forgetLinked(_ instance: LinkMember) { linkedClients[instance.url] = nil }

  /// Why a linked instance didn't open, in words the owner can act on.
  static func linkedProblem(_ error: any Error, instance: LinkMember) -> String {
    if let error = error as? URLError {
      switch error.code {
      case .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateHasBadDate,
        .secureConnectionFailed:
        return "This iPhone doesn't trust \(instance.name)'s certificate yet. On \(instance.name), open Settings, "
          + "Sharing, Add a phone, and install Visor's certificate."
      case .cannotFindHost, .cannotConnectToHost, .timedOut, .networkConnectionLost, .notConnectedToInternet:
        return "\(instance.name) didn't answer. It may be asleep or on another network."
      default: break
      }
    }

    return error.localizedDescription
  }

  /// Opens a linked item where the web would: on the instance whose chat waits on the owner when
  /// that one is linked here too, or else on its own.
  func openLinked(_ item: LinkedItem, on instance: LinkMember) {
    if let waiting = item.remoteWaiting, let there = link?.others.first(where: { $0.url == waiting.instance.url }) {
      path.append(.linked(waiting.chat.key, there))
    } else {
      path.append(.linked(item.key, instance))
    }
  }

  /// Opens a linked instance's `/chat/<key>` page in the app; false when it isn't one of the group's.
  func openRelayed(_ link: URL) -> Bool {
    let parts = link.pathComponents.filter { $0 != "/" }

    guard
      parts.count == 2, parts[0] == "chat",
      let instance = self.link?.others.first(where: { URL(string: $0.url)?.host() == link.host() })
    else { return false }

    path.append(.linked(parts[1], instance))

    return true
  }

  static func path(_ key: String, _ action: String) -> String {
    "/api/tickets/\(key.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? key)/\(action)"
  }
}

nonisolated struct ArchiveRequest: Encodable {
  let key: String
  let archived: Bool
}

/// A Jira ticket or pull request to link, as `ItemLinksSchema` takes them.
nonisolated struct ItemLinks: Encodable, Hashable {
  struct Ticket: Encodable, Hashable { let key: String }

  var linkedTicket: Ticket?
  var pullRequest: String?

  /// Reads a typed Jira key, like TEST-428, or a GitHub pull request's address.
  init?(_ text: String) {
    let typed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if typed.wholeMatch(of: /[A-Z][A-Z0-9]+-\d+/) != nil {
      linkedTicket = Ticket(key: typed)
    } else if typed.contains(/^https:\/\/github\.com\/[^\/]+\/[^\/]+\/pull\/\d+/) {
      pullRequest = typed
    } else {
      return nil
    }
  }

  var label: String { linkedTicket?.key ?? pullRequest.map { "PR #" + ($0.split(separator: "/").last ?? "") } ?? "" }
}

nonisolated struct NewChat: Encodable {
  var content: String
  var links: ItemLinks?
  var images: [ImageAttachment]?
  var folder: String?
  var mode = "folder"
  var agent: AgentSettings?
  var context: String?
}

nonisolated struct AgentSettings: Codable, Hashable {
  let provider: String
  let modelId: String
  let thinkingLevel: ThinkingLevel
  var fast: Bool?
}

nonisolated struct StartedChat: Decodable {
  let key: String
  let summary: String
}
