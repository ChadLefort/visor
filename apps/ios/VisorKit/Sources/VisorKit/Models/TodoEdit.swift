import Foundation

/// What a todo links: one ticket and one project, and its chats and web links.
public struct TodoLinks: Sendable, Hashable {
  public var ticket: String?
  public var project: String?
  public var conversationKeys: [String]
  public var urls: [String]

  public init(ticket: String? = nil, project: String? = nil, conversationKeys: [String] = [], urls: [String] = []) {
    self.ticket = ticket
    self.project = project
    self.conversationKeys = conversationKeys
    self.urls = urls
  }

  /// A list with one linked or taken off, as the web's `withChat` changes one.
  public static func with(_ list: [String], _ value: String, set: Bool) -> [String] {
    set ? (list.contains(value) ? list : list + [value]) : list.filter { $0 != value }
  }
}

extension OwnerTodo {
  /// The series events link it by: its first occurrence's id, or its own.
  public var seriesID: String { series ?? id }

  /// The todo a link naming `id` means now, as the web's `linkedTodo` finds it: that todo while it's
  /// open, or else the open occurrence of its series.
  public static func linked(_ todos: [OwnerTodo], _ id: String) -> OwnerTodo? {
    let named = todos.first { $0.id == id }

    if let named, !named.done { return named }

    let series = named?.seriesID ?? id

    return todos.first { !$0.done && $0.seriesID == series } ?? named
  }

  /// The todos an event can still link, as the web's `linkableTodos`: one per series, its open
  /// occurrence, leaving out a series already linked through any of its occurrences.
  public static func linkable(_ todos: [OwnerTodo], linked ids: [String]) -> [OwnerTodo] {
    let linked = Set(ids.map { id in todos.first { $0.id == id }?.seriesID ?? id })
    var seen = Set<String>()

    return todos.map(\.seriesID).filter { !linked.contains($0) && seen.insert($0).inserted }.compactMap { series in
      Self.linked(todos, series).flatMap { $0.done ? nil : $0 }
    }
  }

  public var links: TodoLinks {
    TodoLinks(ticket: ticket, project: project, conversationKeys: conversationKeys ?? [], urls: urls ?? [])
  }

  /// The body of `/api/todos/<id>/edit`, which sets the whole todo: the title, notes, due date and
  /// links the phone edits, and everything it doesn't sent back as it was.
  public func edit(
    title: String, notes: String, due: Date?, links: TodoLinks? = nil, zone: TimeZone = .current
  )
    -> [String: JSONValue]
  {
    let links = links ?? self.links
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)), "notes": .string(notes),
      "revision": .number(Double(revision)),
    ]

    if let due {
      body["dueAt"] = .string(ISO8601.string(due))
      body["timeZone"] = .string(timeZone ?? zone.identifier)
    }

    // A repeating todo needs its date, so it keeps its schedule only while it has one.
    if let schedule, due != nil { body["repeat"] = schedule }

    if conversationKeys != nil || !links.conversationKeys.isEmpty {
      body["conversationKeys"] = .array(links.conversationKeys.map(JSONValue.string))
    }

    if urls != nil || !links.urls.isEmpty { body["urls"] = .array(links.urls.map(JSONValue.string)) }

    if let ticket = links.ticket { body["ticket"] = .string(ticket) }

    if let project = links.project { body["project"] = .string(project) }

    if let start { body["start"] = start }

    return body
  }

  /// The same todo with a chat linked to it or taken off, as the web's `linkTodoChat` sends it.
  public func linking(chat key: String, set: Bool) -> [String: JSONValue] {
    var links = links

    links.conversationKeys = TodoLinks.with(links.conversationKeys, key, set: set)

    return edit(title: title, notes: notes, due: due, links: links)
  }
}
