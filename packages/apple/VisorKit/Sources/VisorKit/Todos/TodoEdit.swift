import Foundation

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

  public static func with(_ list: [String], _ value: String, set: Bool) -> [String] {
    set ? (list.contains(value) ? list : list + [value]) : list.filter { $0 != value }
  }

  public static func offer(chats: [LinkChat], events: Bool) -> LinkOffer {
    LinkOffer(work: true, pulls: false, events: events, projects: true, web: true, chats: chats)
  }

  public func choices(projects: [Project], chats: [LinkChat]) -> [LinkChoice] {
    let ticket = ticket.map { LinkChoice.ticket(TicketResult(key: $0)) }
    let project = project.map { path in LinkChoice.project(projects.first { $0.path == path } ?? Project(path: path)) }
    let linkedChats = conversationKeys.map { key in
      LinkChoice.chat(chats.first { $0.key == key } ?? LinkChat(key: key))
    }

    return [ticket, project].compactMap { $0 } + linkedChats + urls.map(LinkChoice.url)
  }

  public func rules(_ choices: [LinkChoice]) -> LinkRules {
    LinkRules(
      linked: Set(choices.map(\.id)), single: [.ticket, .project],
      full: LinkRules.full([.chat: conversationKeys.count]))
  }

  public mutating func change(_ choice: LinkChoice, set: Bool) {
    switch choice {
    case .ticket(let linked): ticket = set ? linked.key : nil
    case .project(let linked): project = set ? linked.path : nil
    case .chat(let chat): conversationKeys = Self.with(conversationKeys, chat.key, set: set)
    case .url(let url): urls = Self.with(urls, url, set: set)
    case .todo, .pull, .event: break
    }
  }
}

public struct TodoPlan: Sendable, Hashable {
  public var repeating: JSONValue?
  public var start: JSONValue?

  public init(repeating: JSONValue?, start: JSONValue?) {
    self.repeating = repeating
    self.start = start
  }
}

public struct NewTodo: Encodable, Sendable, Hashable {
  public let title: String
  public let notes: String
  public let conversationKeys: [String]?
  public let urls: [String]?
  public let ticket: String?
  public let project: String?

  public init(title: String, notes: String, links: TodoLinks = TodoLinks()) {
    self.title = title
    self.notes = notes
    conversationKeys = links.conversationKeys.isEmpty ? nil : links.conversationKeys
    urls = links.urls.isEmpty ? nil : links.urls
    ticket = links.ticket
    project = links.project
  }
}

extension OwnerTodo {
  public var seriesID: String { series ?? id }

  public static func linked(_ todos: [OwnerTodo], _ id: String) -> OwnerTodo? {
    let named = todos.first { $0.id == id }

    if let named, !named.done { return named }

    let series = named?.seriesID ?? id

    return todos.first { !$0.done && $0.seriesID == series } ?? named
  }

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

  public func edit(
    title: String, notes: String, due: Date?, links: TodoLinks? = nil, plan: TodoPlan? = nil,
    zone: TimeZone = .current
  )
    -> [String: JSONValue]
  {
    let links = links ?? self.links
    let schedule = plan.map(\.repeating) ?? self.schedule
    let start = plan.map(\.start) ?? self.start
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

  public func linking(chat key: String, set: Bool) -> [String: JSONValue] {
    var links = links

    links.conversationKeys = TodoLinks.with(links.conversationKeys, key, set: set)

    return edit(title: title, notes: notes, due: due, links: links)
  }
}
