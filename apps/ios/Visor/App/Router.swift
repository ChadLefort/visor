import SwiftUI
import VisorKit

enum Route: Hashable {
  case conversation(String)
  /// A conversation on another Visor in the owner's linked group.
  case linked(String, LinkMember)
  /// A shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case terminal(String)
  /// The terminals the phone can open.
  case terminals
  case rexTerminal(session: String, block: String)
  case needsYou
  case archived
  case chats
  case todos
  case calendar
  case code
  case work
  /// A folder's files, and one file in it.
  case folder(CodeFolder)
  case file(CodeFolder, String)
  /// The Jira board, and an issue on it by its key.
  case jira
  case jiraIssue(String)
  /// The owner's pull requests and runs, a pull request, its files, and an Actions run, by repository.
  case github
  case pull(String, Int)
  case pullFiles(String, Int)
  case run(String, Int)
  case settings
  case servers
  /// The sites Visor finds running and the ones opened lately, and one site in a layout.
  case sites
  case site(Site, SiteLayout)
  /// A blank page with the address field up, as New opens one.
  case newPage
  /// A Beszel system's charts, by its id and name.
  case server(String, String)
  /// A file in the web app's editor.
  case editor(CodeFolder, String)
}

extension DeepLink {
  /// The screens a link opens, from Home; nil for a link that isn't a screen, like Go to or Sentinel.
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
    case .editor, .search, .sentinel: nil
    }
  }
}

extension AppModel {
  /// Opens a link the app shows, like a chat's or a ticket's: in Browser when it's on one of the sites
  /// Visor lists, through the address Visor gives it now, and as iOS would otherwise.
  func openLink(_ url: URL) -> OpenURLAction.Result {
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
  /// there; Sentinel, Go to and the editor stay with the Visor shown.
  func open(_ url: URL) {
    if let pairing = PairingLink(url) { return pair(pairing) }

    guard let link = DeepLink(url) else { return }

    if link.routes == nil { open(link) } else { openFound(link) }
  }

  func open(_ link: DeepLink) {
    switch link {
    case .search: paletteOpen = true
    case .sentinel:
      // The island's tap: the full voice view takes over the mic.
      QuickAsk.shared.stop()
      openSentinel()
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
