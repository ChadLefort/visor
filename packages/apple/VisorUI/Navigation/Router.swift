import SwiftUI
import VisorKit

enum Route: Hashable {
  case conversation(String)
  case linked(String, LinkMember)
  case terminal(String, on: LinkMember? = nil)
  case terminals
  case rexTerminal(session: String, block: String, on: LinkMember? = nil)
  case needsYou
  case archived
  case chats
  case todos
  case calendar
  case code
  case work
  case directory(CodeDirectory, changes: Bool = false)
  case file(CodeDirectory, String)
  case jira
  case jiraIssue(String)
  case github
  case pull(String, Int)
  case pullFiles(String, Int)
  case run(String, Int)
  case settings
  case servers
  case sites
  case site(Site, SiteLayout? = nil)
  case newPage
  case server(String, String)
  case container(systemId: String, systemName: String, ref: String, containerId: String?, name: String)
  case editor(CodeDirectory, String, line: Int? = nil)
  case usage
  #if os(macOS)
    case bot
    case newChat(String)
  #endif

  var hidesTabBar: Bool {
    switch self {
    case .conversation, .linked, .terminal, .rexTerminal, .editor, .site, .newPage: true
    default: false
    }
  }

  var diagnosticKind: String {
    switch self {
    case .conversation: "conversation"
    case .linked: "linked"
    case .terminal: "terminal"
    case .terminals: "terminals"
    case .rexTerminal: "rexTerminal"
    case .needsYou: "needsYou"
    case .archived: "archived"
    case .chats: "chats"
    case .todos: "todos"
    case .calendar: "calendar"
    case .code: "code"
    case .work: "work"
    case .directory: "directory"
    case .file: "file"
    case .jira: "jira"
    case .jiraIssue: "jiraIssue"
    case .github: "github"
    case .pull: "pull"
    case .pullFiles: "pullFiles"
    case .run: "run"
    case .settings: "settings"
    case .servers: "servers"
    case .sites: "sites"
    case .site: "site"
    case .newPage: "newPage"
    case .server: "server"
    case .container: "container"
    case .editor: "editor"
    case .usage: "usage"
    #if os(macOS)
      case .bot: "bot"
      case .newChat: "newChat"
    #endif
    }
  }
}

extension DeepLink {
  var routes: [Route]? {
    switch self {
    case .home: []
    case .needs: [.needsYou]
    case .chats: [.chats]
    case .chat(let key), .reply(let key): [.conversation(key)]
    case .terminal(let id): [.terminal(id)]
    case .terminals: [.terminals]
    case .rex(let session, let block): [.terminals, .rexTerminal(session: session, block: block)]
    case .settings: [.settings]
    case .todos: [.todos]
    case .calendar: [.calendar]
    case .code: [.code]
    case .work: [.work]
    case .servers: [.servers]
    case .server(let id): [.servers, .server(id, "")]
    case .browser: [.sites]
    case .jira(let key): [.jira] + (key.map { [.jiraIssue($0)] } ?? [])
    case .github: [.github]
    case .pull(let repository, let number): [.github, .pull(repository, number)]
    case .run(let repository, let id): [.github, .run(repository, id)]
    case .usage: [.usage]
    #if os(macOS)
      case .bot: [.bot]
      case .editor, .search, .mascot, .newChat, .linked: nil
    #else
      case .editor, .search, .mascot, .newChat, .linked, .bot: nil
    #endif
    }
  }
}

extension AppModel {
  func turn(_ navigation: Navigation, to path: [Route], in place: Place? = nil) {
    let place = place ?? navigation.shown(among: tabs)

    #if os(iOS)
      let opens = path.count > navigation.paths[place, default: []].count

      if opens, panes.goToPane(showing: path.last, besides: navigation) { return }
    #endif

    navigation.paths[place] = path
  }

  func push(_ route: Route, in navigation: Navigation) {
    turn(navigation, to: navigation.paths[navigation.shown(among: tabs), default: []] + [route])
  }

  func show(_ routes: [Route], in place: Navigation? = nil) {
    let navigation = place ?? navigation

    sidebarOpen = false

    #if os(iOS)
      if panes.goToPane(showing: routes.last, besides: navigation) { return }
    #endif

    if case .conversation(let key) = routes.last { seen.open(key, in: queries) }

    navigation.show(routes, among: tabs)
  }

  func openLink(_ url: URL) -> OpenURLAction.Result {
    // Text in the app, like an agent's reply, never pairs: iOS would hand the link back as if opened from outside.
    if PairingLink(url) != nil { return .discarded }

    if url.scheme == nil {
      guard let link = DeepLink.fromPath(url.path(percentEncoded: true)) else { return .discarded }

      open(link)

      return .handled
    }

    guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), client != nil else { return .systemAction }

    let navigation = navigation

    Task {
      await sites.load(queries)

      if let (site, address) = Site.listed(url, in: sites.listed) {
        push(.site(site.at(address)), in: navigation)
      } else {
        await SystemLinks.open(url)
      }
    }

    return .handled
  }

  /// External `visor://` links from widgets, notifications and intents refer to this phone's own
  /// Visor, so screen links switch there; overlay actions (mascot, Go to, new chat, editor) stay on the Visor shown.
  func open(_ url: URL) {
    // A link says where to go, so the app no longer comes back to the Visor it showed last.
    returnedToInstance = true

    if let pairing = PairingLink(url) { return pair(pairing) }

    guard let link = DeepLink(url) else { return }

    if link.routes == nil { open(link) } else { openFound(link) }
  }

  func open(_ link: DeepLink) {
    switch link {
    case .search: paletteOpen = true
    case .chat(let key): showConversation(key)
    case .newChat: if compose == nil { compose = NewChatRequest() }
    case .mascot: openMascot()
    case .editor(let directory, let file):
      path.append(.editor(CodeDirectory(path: directory, name: (directory as NSString).lastPathComponent), file))
    case .reply(let key):
      replying = ReplyRequest(key: key)

      if path.last == .conversation(key) { sidebarOpen = false } else { showConversation(key) }
    case .linked(let key, let instance):
      let navigation = navigation

      Task { await openLinkedConversation(key, at: instance, in: navigation) }
    default:
      if let routes = link.routes { show(routes) }
    }
  }

  func newChat(_ request: NewChatRequest) {
    compose = request

    #if os(macOS)
      if let page = request.page { show(Place.work.path + [.newChat(page)]) }
    #endif
  }

  #if canImport(UIKit)
    func showConversation(_ key: String) { show([.conversation(key)]) }
  #endif
}
