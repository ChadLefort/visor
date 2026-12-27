import Foundation
import VisorKit

enum PaneRoutes {
  private static let site = "/site"
  private static let editor = "/editor"
  private static let linked = "/linked"
  #if os(macOS)
    private static let newChat = "/new-chat"
  #else
    private static let directory = "/directory"
  #endif

  static func path(_ route: Route) -> String? {
    let link: DeepLink? =
      switch route {
      case .conversation(let key): .chat(key)
      case .jiraIssue(let key): .jira(key)
      case .pull(let repository, let number): .pull(repository: repository, number: number)
      case .run(let repository, let id): .run(repository: repository, id: id)
      case .server(let id, _): .server(id)
      #if os(iOS)
        case .terminal(let id, on: nil): .terminal(id)
        case .rexTerminal(let session, let block, on: nil): .rex(session: session, block: block)
        case .settings: .settings
        default: Place(root: route)?.link
      #else
        default: nil
      #endif
      }

    return link.map { "/" + ($0.url.host() ?? "") + $0.url.path() } ?? named(route)
  }

  private static func named(_ route: Route) -> String? {
    switch route {
    case .editor(let directory, let file, _): VisorClient.path(editor, ["folder": directory.path, "file": file])
    #if os(macOS)
      case .newChat(let project): VisorClient.path(newChat, ["folder": project])
    #else
      case .directory(let directory, let changes):
        VisorClient.path(Self.directory, ["folder": directory.path, "changes": "\(changes)"])
    #endif
    case .linked(let key, let member):
      VisorClient.path(
        linked,
        [("key", key), ("url", member.url), ("name", member.name)]
          + [("color", member.color), ("icon", member.icon)].compactMap { name, value in value.map { (name, $0) } })
    case .site(let site, _):
      (site.address ?? URL(string: site.localUrl)).map { VisorClient.path(Self.site, ["url": $0.absoluteString]) }
    default: nil
    }
  }

  static func route(_ path: String) -> Route? { asked(path) ?? DeepLink.fromPath(path)?.routes?.last }

  static func pages(_ path: String, app: AppModel) -> [Route] {
    let normalized = path.hasPrefix("/") ? path : "/" + path

    if let route = asked(normalized) {
      switch route {
      case .site: return [.sites, route]
      case .editor: return [.code, route]
      #if os(macOS)
        case .newChat: return [.work, route]
      #else
        case .directory: return [.code, route]
      #endif
      default: return [route]
      }
    }

    let link = DeepLink.fromPath(normalized)

    #if os(macOS)
      if case .chat(let key) = link { return app.routes(toConversation: key) }
    #endif

    return link?.routes ?? []
  }

  // oxlint-disable-next-line visor/comments -- the app's deep links carry no web page and open a file in a window of its own
  /// A web page, an open file or folder, a project's new chat and a linked Visor's conversation have no deep link that shows
  /// them in place, so a stored layout names them with paths of its own.
  private static func asked(_ path: String) -> Route? {
    guard let parts = URLComponents(string: path) else { return nil }

    let value = { (name: String) in parts.queryItems?.first { $0.name == name }?.value }

    switch parts.path {
    case site: return value("url").flatMap(Site.typed).map { .site($0) }
    case editor:
      guard let folder = value("folder"), let file = value("file") else { return nil }

      return .editor(CodeDirectory(path: folder, name: (folder as NSString).lastPathComponent), file)
    #if os(macOS)
      case newChat: return value("folder").map { .newChat($0) }
    #else
      case directory:
        return value("folder").map {
          .directory(
            CodeDirectory(path: $0, name: ($0 as NSString).lastPathComponent), changes: value("changes") == "true")
        }
    #endif
    case linked:
      guard let key = value("key"), let url = value("url"), let name = value("name") else { return nil }

      return .linked(key, LinkMember(url: url, name: name, color: value("color"), icon: value("icon")))
    default: return nil
    }
  }
}
