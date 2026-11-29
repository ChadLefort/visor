import SwiftUI
import VisorKit

enum Route: Hashable {
  case conversation(String)
  case linked(String, LinkMember)
  case terminal(String)
  case terminals
  case rexTerminal(session: String, block: String)
  case needsYou
  case archived
  case chats
  case todos
  case calendar
  case code
  case work
  case folder(CodeFolder)
  case file(CodeFolder, String)
  case jira
  case jiraIssue(String)
  case github
  case pull(String, Int)
  case pullFiles(String, Int)
  case run(String, Int)
  case settings
  case servers
  case sites
  case site(Site, SiteLayout)
  case newPage
  case server(String, String)
  case editor(CodeFolder, String)

  /// Screens with bars of their own where the tab bar would be, so the tab bar and the mascot's button
  /// over it hide while one is on top.
  var hidesTabBar: Bool {
    switch self {
    case .conversation, .linked, .terminal, .rexTerminal, .editor, .site, .newPage: true
    default: false
    }
  }
}

extension DeepLink {
  /// The screens a link opens, from Home; nil for a link that isn't a screen, like Go to or the mascot.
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
    case .browser: [.sites]
    case .jira(let key): [.jira] + (key.map { [.jiraIssue($0)] } ?? [])
    case .github: [.github]
    case .pull(let repository, let number): [.github, .pull(repository, number)]
    case .run(let repository, let id): [.github, .run(repository, id)]
    case .editor, .search, .mascot, .newChat: nil
    }
  }
}

extension AppModel {
  /// Opens a link the app shows, like a chat's or a ticket's: in Browser when it's on one of the sites
  /// Visor lists, through the address Visor gives it now, and as iOS would otherwise.
  func openLink(_ url: URL) -> OpenURLAction.Result {
    // Text in the app, like an agent's reply, never pairs: iOS would hand the link back as if opened from outside.
    if PairingLink(url) != nil { return .discarded }

    guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let client else { return .systemAction }

    Task {
      await sites.load(client)

      if let (site, address) = Site.listed(url, in: sites.listed) {
        path.append(.site(site.at(address), .phone))
      } else {
        await UIApplication.shared.open(url)
      }
    }

    return .handled
  }

  /// Opens what a `visor://` link names. Widgets, notifications, intents and the Action button open
  /// the app through these. What they show is this phone's own Visor's, so a screen they name opens
  /// there; the mascot, Go to and the editor stay with the Visor shown.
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
    case .newChat: if compose == nil { compose = NewChatRequest() }
    case .mascot:
      QuickAsk.shared.stop()
      openMascot()
    case .editor(let folder, let file):
      path.append(.editor(CodeFolder(path: folder, name: (folder as NSString).lastPathComponent), file))
    case .reply(let key):
      replying = ReplyRequest(key: key)

      if path.last == .conversation(key) { sidebarOpen = false } else { show([.conversation(key)]) }
    default:
      if let routes = link.routes { show(routes) }
    }
  }
}
