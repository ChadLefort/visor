import Foundation

public struct SharedLink: Sendable, Hashable {
  public let url: URL
  public let title: String?

  public var label: String {
    title ?? (url.host().map { $0 + url.path() } ?? url.absoluteString)
  }
}

public struct SharedContent: Sendable, Hashable {
  public private(set) var links: [SharedLink] = []
  public private(set) var texts: [String] = []

  public init() {}

  public var isEmpty: Bool { links.isEmpty && texts.isEmpty }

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

  public mutating func add(text: String) {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !texts.contains(trimmed) else { return }

    if WebLink.valid(trimmed), let url = URL(string: trimmed) { add(link: url) } else { texts.append(trimmed) }
  }

  public func message(task: String, files: [UploadedFile] = []) -> String {
    let pages = links.map { link in link.title.map { "\($0)\n\(link.url.absoluteString)" } ?? link.url.absoluteString }
    let parts = [task.trimmingCharacters(in: .whitespacesAndNewlines)] + pages + texts

    return UploadedFile.withFiles(parts.filter { !$0.isEmpty }.joined(separator: "\n\n"), files)
  }

  public var chatLinks: NewChatLinks? {
    for link in links {
      let parts = link.url.pathComponents

      // The server takes a pull request's own address, so a tab of it, like /files, links the pull request.
      let pull = parts.count >= 5 ? "https://\(link.url.host() ?? "")/\(parts[1...4].joined(separator: "/"))" : ""

      if PullRequestURL.parts(pull) != nil { return NewChatLinks(tickets: [], pulls: [pull]) }

      if let browse = parts.firstIndex(of: "browse"), browse + 1 < parts.count, JiraKey.matches(parts[browse + 1]) {
        return NewChatLinks(tickets: [(key: parts[browse + 1], summary: nil)], pulls: [])
      }
    }

    return nil
  }

  public func todo(task: String, project: String? = nil) -> SharedTodo? {
    let typed = task.trimmingCharacters(in: .whitespacesAndNewlines)
    let firstLine = texts.first?.split(separator: "\n", omittingEmptySubsequences: true).first.map(String.init)
    let title = [typed, links.first?.label ?? "", firstLine ?? ""].first { !$0.isEmpty }

    guard let title else { return nil }

    let limits = ServerLimits.server
    let urls = links.map(\.url.absoluteString).filter { $0.utf16.count <= limits.webLink }

    return SharedTodo(
      title: String(title.prefix(limits.todoTitle)),
      notes: String(texts.joined(separator: "\n\n").prefix(limits.todoNotes)),
      urls: urls.isEmpty ? nil : Array(urls.prefix(limits.links)), project: project)
  }
}

public struct SharedTodo: Encodable, Sendable, Hashable {
  public let title: String
  public let notes: String
  public let urls: [String]?
  public let project: String?
}
