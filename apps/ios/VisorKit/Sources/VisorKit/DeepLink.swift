import Foundation

public enum DeepLink: Codable, Sendable, Hashable {
  case home, needs, chats, terminals, settings, todos, calendar, code, work, github, servers, browser, search, mascot
  case bot, usage
  case newChat
  case chat(String)
  /// A conversation with its composer open, as a Live Activity's Reply opens it, since an intent
  /// there can't take text.
  case reply(String)
  case linked(String, instance: String)
  case terminal(String)
  case rex(session: String, block: String)
  case jira(String?)
  case server(String)
  case pull(repository: String, number: Int)
  case run(repository: String, id: Int)
  case editor(directory: String, file: String)

  private static var scheme: String { Contract.shared.appUrlScheme }

  private static let plain: [String: DeepLink] = [
    "home": .home, "needs": .needs, "chats": .chats, "terminals": .terminals, "settings": .settings,
    "todos": .todos, "calendar": .calendar, "code": .code, "work": .work, "servers": .servers, "search": .search,
    "github": .github, "browser": .browser, "bot": .bot, "usage": .usage,
    "mascot": .mascot, "new-chat": .newChat,
  ]

  private static let macOnly: Set<DeepLink> = [.bot, .usage]

  public static func fromPath(_ path: String) -> DeepLink? {
    guard path.hasPrefix("/"), !path.hasPrefix("//") else { return nil }

    return URL(string: "\(scheme):/" + path).flatMap(DeepLink.init).flatMap { macOnly.contains($0) ? nil : $0 }
  }

  public init?(_ url: URL) {
    guard url.scheme == Self.scheme, let host = url.host() else { return nil }

    let parts = url.pathComponents.filter { $0 != "/" }
    let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []

    switch host {
    case "chat":
      guard let key = parts.first else { return nil }

      self = .chat(key)
    case "reply":
      guard let key = parts.first else { return nil }

      self = .reply(key)
    case "linked":
      guard let key = parts.first, let instance = query.first(where: { $0.name == "instance" })?.value else {
        return nil
      }

      self = .linked(key, instance: instance)
    case "terminal": self = .terminal(parts.first ?? "home")
    case "rex":
      guard parts.count == 2 else { return nil }

      self = .rex(session: parts[0], block: parts[1])
    case "jira": self = .jira(parts.first)
    case "servers": self = parts.first.map(DeepLink.server) ?? .servers
    case "github":
      if parts.count == 4, let number = Int(parts[3]) {
        let repository = "\(parts[0])/\(parts[1])"

        self =
          parts[2] == "runs" ? .run(repository: repository, id: number) : .pull(repository: repository, number: number)
      } else {
        self = .github
      }
    case "editor":
      guard
        let directory = query.first(where: { $0.name == "folder" })?.value,
        let file = query.first(where: { $0.name == "file" })?.value
      else { return nil }

      self = .editor(directory: directory, file: file)
    default:
      guard let link = Self.plain[host] else { return nil }

      self = link
    }
  }

  public var url: URL {
    let base = "\(Self.scheme)://"
    let text: String =
      switch self {
      case .home: "\(base)home"
      case .needs: "\(base)needs"
      case .chats: "\(base)chats"
      case .terminals: "\(base)terminals"
      case .settings: "\(base)settings"
      case .todos: "\(base)todos"
      case .calendar: "\(base)calendar"
      case .code: "\(base)code"
      case .work: "\(base)work"
      case .github: "\(base)github"
      case .servers: "\(base)servers"
      case .browser: "\(base)browser"
      case .bot: "\(base)bot"
      case .usage: "\(base)usage"
      case .search: "\(base)search"
      case .mascot: "\(base)mascot"
      case .newChat: "\(base)new-chat"
      case .chat(let key): "\(base)chat/\(VisorClient.escape(key))"
      case .reply(let key): "\(base)reply/\(VisorClient.escape(key))"
      case .linked(let key, let instance):
        base + VisorClient.path("linked/\(VisorClient.escape(key))", ["instance": instance])
      case .terminal(let id): "\(base)terminal/\(VisorClient.escape(id))"
      case .rex(let session, let block): "\(base)rex/\(VisorClient.escape(session))/\(VisorClient.escape(block))"
      case .jira(let key): "\(base)jira" + (key.map { "/\(VisorClient.escape($0))" } ?? "")
      case .server(let id): "\(base)servers/\(VisorClient.escape(id))"
      case .pull(let repository, let number): "\(base)github/\(repository)/pull/\(number)"
      case .run(let repository, let id): "\(base)github/\(repository)/runs/\(id)"
      case .editor(let directory, let file): base + VisorClient.path("editor", ["folder": directory, "file": file])
      }

    guard let built = URL(string: text) ?? URL(string: "\(base)home") else {
      preconditionFailure("Invalid deep link scheme: \(Self.scheme)")
    }

    return built
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.singleValueContainer()
    let raw = try container.decode(String.self)

    guard let url = URL(string: raw), let link = DeepLink(url) else {
      throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid deep link: \(raw)")
    }

    self = link
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()

    try container.encode(url.absoluteString)
  }
}
