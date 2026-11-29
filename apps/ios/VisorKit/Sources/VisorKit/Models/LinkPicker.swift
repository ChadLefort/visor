import Foundation

public enum LinkKind: String, CaseIterable, Sendable {
  case todo, event, chat, ticket, pull, project, url

  public var symbol: String {
    switch self {
    case .todo: "checklist"
    case .event: "calendar"
    case .chat: "bubble.left"
    case .ticket: "square.stack.3d.up"
    case .pull: "arrow.triangle.pull"
    case .project: "folder"
    case .url: "link"
    }
  }

  public var one: String {
    switch self {
    case .pull: "pull request"
    case .url: "web link"
    default: rawValue
    }
  }

  public var many: String { one + "s" }
}

public struct LinkTodo: Decodable, Sendable, Hashable {
  public let id: String
  public let title: String
  public let dueAt: String?

  public init(id: String, title: String, dueAt: String? = nil) {
    self.id = id
    self.title = title
    self.dueAt = dueAt
  }

  public init(_ todo: OwnerTodo) { self.init(id: todo.id, title: todo.title, dueAt: todo.dueAt) }

  public var due: Date? { dueAt.flatMap(ISO8601.date) }
}

public struct LinkChat: Decodable, Sendable, Hashable {
  public let key: String
  public let summary: String
  public let repository: String?
  public let updatedAt: String

  public init(_ ticket: Ticket) {
    key = ticket.key
    summary = ticket.summary
    repository = ticket.repository
    updatedAt = ticket.updatedAt
  }

  public init(key: String) {
    self.key = key
    summary = key
    repository = nil
    updatedAt = ""
  }

  public var place: String { repository.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "General chat" }
}

public struct PlanningEvent: Decodable, Sendable, Hashable {
  public let id: String
  public let title: String
  public let start: String
  public let end: String
  public let allDay: Bool
  public let timeZone: String

  public init(_ event: VisorEvent) {
    id = event.id
    title = event.title
    allDay = event.time.allDay
    start = (allDay ? event.time.startDate : event.time.start) ?? ""
    end = (allDay ? event.time.endDate : event.time.end) ?? ""
    timeZone = allDay ? "UTC" : event.time.timeZone ?? "UTC"
  }

  public var starts: Date? {
    allDay ? ISO8601.day(start) : ISO8601.date(start)
  }
}

public struct LinkedPlanning: Decodable, Sendable, Hashable {
  public let todos: [LinkTodo]
  public let events: [PlanningEvent]
}

public struct TicketResult: Decodable, Sendable, Hashable {
  public let key: String
  public let summary: String
  public let status: String?
  /// Jira's own grouping: `new`, `indeterminate` or `done`.
  public let statusCategory: String?

  public init(key: String, summary: String = "") {
    self.key = key
    self.summary = summary
    status = nil
    statusCategory = nil
  }
}

public struct PullResult: Decodable, Sendable, Hashable {
  public let url: String
  public let number: Int
  public let repository: String
  public let title: String
  public let stage: String?
  public let statusLabel: String?

  init(url: String, number: Int, repository: String) {
    self.url = url
    self.number = number
    self.repository = repository
    title = ""
    stage = nil
    statusLabel = nil
  }

  public var name: String {
    (repository.split(separator: "/").last.map(String.init) ?? repository) + number.issueReference
  }

  public var status: (label: String, stage: String)? {
    guard let statusLabel, let stage else { return nil }

    return (statusLabel, stage)
  }
}

public enum LinkChoice: Sendable, Hashable, Identifiable {
  case todo(LinkTodo)
  case event(PlanningEvent)
  case chat(LinkChat)
  case ticket(TicketResult)
  case pull(PullResult)
  case project(Project)
  case url(String)

  public var kind: LinkKind {
    switch self {
    case .todo: .todo
    case .event: .event
    case .chat: .chat
    case .ticket: .ticket
    case .pull: .pull
    case .project: .project
    case .url: .url
    }
  }

  public var value: String {
    switch self {
    case .todo(let todo): todo.id
    case .event(let event): event.id
    case .chat(let chat): chat.key
    case .ticket(let ticket): ticket.key
    case .pull(let pull): pull.url
    case .project(let project): project.path
    case .url(let url): url
    }
  }

  public var name: String {
    switch self {
    case .todo(let todo): todo.title
    case .event(let event): event.title
    case .chat(let chat): chat.summary
    case .ticket(let ticket): ticket.key
    case .pull(let pull): pull.name
    case .project(let project): project.name
    case .url(let url): url
    }
  }

  public var id: String { Self.id(kind, value) }

  public static func id(_ kind: LinkKind, _ value: String) -> String { "\(kind.rawValue):\(value)" }
}

public struct LinkOffer: Sendable {
  public var work = false
  public var pulls = true
  public var events = false
  public var projects = false
  public var web = false
  public var todos: [LinkTodo]?
  public var chats: [LinkChat]?

  public init(
    work: Bool = false, pulls: Bool = true, events: Bool = false, projects: Bool = false, web: Bool = false,
    todos: [LinkTodo]? = nil, chats: [LinkChat]? = nil
  ) {
    self.work = work
    self.pulls = pulls
    self.events = events
    self.projects = projects
    self.web = web
    self.todos = todos
    self.chats = chats
  }

  public var kinds: [LinkKind] {
    LinkKind.allCases.filter { kind in
      switch kind {
      case .todo: todos != nil
      case .event: events
      case .chat: chats != nil
      case .ticket: work
      case .pull: work && pulls
      case .project: projects
      case .url: web
      }
    }
  }

  public var prompt: String { kinds.count > 2 ? "Search" : "Search \(Self.listed(kinds.map(\.many), last: "and"))" }

  static func listed(_ words: [String], last: String) -> String {
    guard let final = words.last, words.count > 1 else { return words.first ?? "" }

    return "\(words.dropLast().joined(separator: ", ")) \(last) \(final)"
  }
}

extension LinkOffer {
  public static func own(_ todos: [OwnerTodo]) -> LinkOffer {
    LinkOffer(work: true, events: true, todos: todos.filter { !$0.done }.map(LinkTodo.init))
  }
}

public struct FoundLinks: Sendable {
  public var tickets: [TicketResult] = []
  public var pulls: [PullResult] = []
  public var events: [PlanningEvent] = []
  public var projects: [Project] = []

  public init(
    tickets: [TicketResult] = [], pulls: [PullResult] = [], events: [PlanningEvent] = [], projects: [Project] = []
  ) {
    self.tickets = tickets
    self.pulls = pulls
    self.events = events
    self.projects = projects
  }
}

public struct LinkGroup: Sendable, Identifiable {
  public let name: String
  public let kind: LinkKind
  public let items: [LinkChoice]

  public var id: LinkKind { kind }
}

extension LinkGroup {
  public static var suggested: Int { Contract.shared.search.suggested }

  public static func all(_ offer: LinkOffer, query: String, found: FoundLinks) -> [LinkGroup] {
    let kinds = Set(offer.kinds)
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let tickets = kinds.contains(.ticket) ? typedTicket(term, found.tickets) + found.tickets : []
    let pulls = kinds.contains(.pull) ? typedPull(term, found.pulls) + found.pulls : []

    func matching(_ text: String) -> Bool {
      term.isEmpty || text.range(of: term, options: [.caseInsensitive, .diacriticInsensitive]) != nil
    }

    func shown<T>(_ items: [T], _ text: (T) -> String) -> [T] {
      Array(items.filter { matching(text($0)) }.prefix(suggested))
    }

    let groups = [
      LinkGroup(name: "Todos", kind: .todo, items: shown(offer.todos ?? [], \.title).map(LinkChoice.todo)),
      LinkGroup(
        name: "Events", kind: .event,
        items: shown(kinds.contains(.event) ? found.events : [], \.title).map(LinkChoice.event)),
      LinkGroup(
        name: "Chats", kind: .chat,
        items: (offer.chats ?? []).filter { matching("\($0.summary) \($0.key) \($0.repository ?? "")") }.map(
          LinkChoice.chat)),
      LinkGroup(name: "Tickets", kind: .ticket, items: tickets.map(LinkChoice.ticket)),
      LinkGroup(name: "Pull requests", kind: .pull, items: pulls.map(LinkChoice.pull)),
      LinkGroup(
        name: "Web link", kind: .url,
        items: (kinds.contains(.url) && WebLink.valid(term) ? [term] : []).map(LinkChoice.url)),
      LinkGroup(
        name: "Projects", kind: .project,
        items: shown(kinds.contains(.project) ? found.projects : []) { "\($0.name) \($0.path)" }.map(LinkChoice.project)
      ),
    ]
    let lead = pulls.contains { $0.url == term } ? ["Pull requests", "Web link"] : ["Web link"]

    func rank(_ group: LinkGroup) -> Int { lead.firstIndex(of: group.name) ?? lead.count }

    return groups.filter { !$0.items.isEmpty }.enumerated().sorted {
      (rank($0.element), $0.offset) < (rank($1.element), $1.offset)
    }.map(\.element)
  }

  static func typedTicket(_ term: String, _ tickets: [TicketResult]) -> [TicketResult] {
    JiraKey.matches(term) && !tickets.contains { $0.key == term } ? [TicketResult(key: term)] : []
  }

  static func typedPull(_ term: String, _ pulls: [PullResult]) -> [PullResult] {
    guard let (owner, name, number) = PullRequestURL.parts(term), !pulls.contains(where: { $0.url == term }) else {
      return []
    }

    return [PullResult(url: term, number: number, repository: "\(owner)/\(name)")]
  }
}

public struct LinkRules: Sendable {
  public var linked: Set<String>
  public var single: Set<LinkKind> = []
  public var locked: Set<String> = []
  public var full: Set<LinkKind> = []

  public init(
    linked: Set<String>, single: Set<LinkKind> = [], locked: Set<String> = [], full: Set<LinkKind> = []
  ) {
    self.linked = linked
    self.single = single
    self.locked = locked
    self.full = full
  }

  public static func full(_ counts: [LinkKind: Int]) -> Set<LinkKind> {
    Set(counts.filter { $0.value >= ServerLimits.server.links }.keys)
  }

  public func isLinked(_ choice: LinkChoice) -> Bool { linked.contains(choice.id) }

  public func isDisabled(_ choice: LinkChoice) -> Bool {
    locked.contains(choice.id) || (full.contains(choice.kind) && !isLinked(choice))
  }

  public func tapped(_ choice: LinkChoice) -> Set<String> {
    if isLinked(choice) { return linked.subtracting([choice.id]) }

    let prefix = "\(choice.kind.rawValue):"
    let kept = single.contains(choice.kind) ? linked.filter { !$0.hasPrefix(prefix) } : linked

    return kept.union([choice.id])
  }
}

public enum WebLink {
  public static func valid(_ text: String) -> Bool {
    guard text.utf16.count <= ServerLimits.server.webLink,
      !text.unicodeScalars.contains(where: {
        CharacterSet.whitespacesAndNewlines.contains($0) || CharacterSet.controlCharacters.contains($0)
      }),
      let parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased(),
      ["http", "https"].contains(scheme),
      let host = parts.host, !host.isEmpty
    else { return false }

    return parts.user == nil && parts.password == nil
  }
}

public enum PullRequestURL {
  public static func parts(_ text: String) -> (owner: String, name: String, number: Int)? {
    guard let regex = Contract.regex(Contract.shared.pullRequestUrl), let match = text.wholeMatch(of: regex),
      match.count == 4, let owner = match[1].substring, let name = match[2].substring,
      let number = match[3].substring.flatMap({ Int($0) })
    else { return nil }

    return (String(owner), String(name), number)
  }
}
