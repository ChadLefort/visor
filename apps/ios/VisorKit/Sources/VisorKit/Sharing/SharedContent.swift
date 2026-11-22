import Foundation

/// A web page another app shared, with the title it gave.
public struct SharedLink: Sendable, Hashable {
  public let url: URL
  public let title: String?

  /// The title, or the address without its scheme when there's none.
  public var label: String {
    title ?? (url.host().map { $0 + url.path() } ?? url.absoluteString)
  }
}

/// The links and text another app shared into Visor, and the chat or todo they start. Pictures and
/// files travel beside them, as `POST /api/chats` takes pictures and `/api/uploads` files.
public struct SharedContent: Sendable, Hashable {
  public private(set) var links: [SharedLink] = []
  public private(set) var texts: [String] = []

  public init() {}

  public var isEmpty: Bool { links.isEmpty && texts.isEmpty }

  /// Adds a web page once, however many ways the sharing app offered it.
  public mutating func add(link url: URL, title: String? = nil) {
    guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
      add(text: url.absoluteString)

      return
    }

    let title = title?.trimmingCharacters(in: .whitespacesAndNewlines)
    let named = title.flatMap { $0.isEmpty || $0 == url.absoluteString ? nil : $0 }

    if let index = links.firstIndex(where: { $0.url == url }) {
      if links[index].title == nil, let named { links[index] = SharedLink(url: url, title: named) }

      return
    }

    links.append(SharedLink(url: url, title: named))
  }

  /// Adds text, or a link when the text is only a web address, as some apps share a page.
  public mutating func add(text: String) {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !texts.contains(trimmed) else { return }

    if let url = Self.webAddress(trimmed) { add(link: url) } else { texts.append(trimmed) }
  }

  /// The chat's first message: what to do, then each page, the text and the uploaded files, which
  /// Visor reads as `withFiles` lists them.
  public func message(task: String, files: [UploadedFile] = []) -> String {
    let pages = links.map { link in link.title.map { "\($0)\n\(link.url.absoluteString)" } ?? link.url.absoluteString }
    let parts = [task.trimmingCharacters(in: .whitespacesAndNewlines)] + pages + texts

    return UploadedFile.withFiles(parts.filter { !$0.isEmpty }.joined(separator: "\n\n"), files)
  }

  /// The first page that's a Jira issue or a GitHub pull request, which the chat links as the web's
  /// composer does.
  public var chatLinks: NewChatLinks? {
    for link in links {
      let parts = link.url.pathComponents

      // The server takes a pull request's own address, so a tab of it, like /files, links the pull request.
      if link.url.host() == "github.com", parts.count >= 5, parts[3] == "pull", Int(parts[4]) != nil {
        return NewChatLinks(tickets: [], pulls: ["https://github.com/\(parts[1])/\(parts[2])/pull/\(parts[4])"])
      }

      if let browse = parts.firstIndex(of: "browse"), browse + 1 < parts.count, JiraKey.matches(parts[browse + 1]) {
        return NewChatLinks(tickets: [(key: parts[browse + 1], summary: nil)], pulls: [])
      }
    }

    return nil
  }

  /// A todo for what was shared, as `POST /api/todos` takes one: titled by what to do, or else the
  /// first page or line of text, with the pages as its links. Nil when there's nothing to title it.
  public func todo(task: String, project: String? = nil) -> SharedTodo? {
    let typed = task.trimmingCharacters(in: .whitespacesAndNewlines)
    let firstLine = texts.first?.split(separator: "\n", omittingEmptySubsequences: true).first.map(String.init)
    let title = [typed, links.first?.label ?? "", firstLine ?? ""].first { !$0.isEmpty }

    guard let title else { return nil }

    let urls = links.map(\.url.absoluteString).filter { $0.count <= SharedTodo.urlLength }

    return SharedTodo(
      title: String(title.prefix(SharedTodo.titleLength)),
      notes: String(texts.joined(separator: "\n\n").prefix(SharedTodo.notesLength)),
      urls: urls.isEmpty ? nil : Array(urls.prefix(SharedTodo.links)), project: project)
  }

  private static func webAddress(_ text: String) -> URL? {
    guard !text.contains(where: \.isWhitespace), let url = URL(string: text),
      ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host()?.isEmpty == false
    else { return nil }

    return url
  }
}

/// A todo to add, as `TodoInputSchema` takes one.
public struct SharedTodo: Encodable, Sendable, Hashable {
  static let titleLength = 300
  static let notesLength = 30000
  static let urlLength = 2048
  static let links = 20

  public let title: String
  public let notes: String
  public let urls: [String]?
  public let project: String?
}
