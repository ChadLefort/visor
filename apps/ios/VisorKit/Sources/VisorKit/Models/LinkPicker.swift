import Foundation

/// What the link picker links, in the order it lists them, as the web's `LinkKind` names them.
public enum LinkKind: String, CaseIterable, Sendable {
  case todo, event, chat, ticket, pull, project, url

  /// The SF Symbol a row of this kind shows.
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

  /// What one is called, as the web picker's title names it.
  public var one: String {
    switch self {
    case .pull: "pull request"
    case .url: "web link"
    default: rawValue
    }
  }

  /// What its search prompt calls several.
  public var many: String { one + "s" }
}

/// An open todo the picker can offer.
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

/// A chat the picker can offer, with what its row and filter read.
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

  /// A chat this phone doesn't list, by its key.
  public init(key: String) {
    self.key = key
    summary = key
    repository = nil
    updatedAt = ""
  }

  /// Where it works.
  public var place: String { repository.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "General chat" }
}

/// An event as a conversation's linked context lists it, `PlanningEventSchema`: an all-day one's
/// start is its date.
public struct PlanningEvent: Decodable, Sendable, Hashable {
  public let id: String
  public let title: String
  public let start: String
  public let end: String
  public let allDay: Bool
  public let timeZone: String

  /// One of Visor's own events as the web's `planningEvent` lists it.
  public init(_ event: VisorEvent) {
    id = event.id
    title = event.title
    allDay = event.time.allDay
    start = (allDay ? event.time.startDate : event.time.start) ?? ""
    end = (allDay ? event.time.endDate : event.time.end) ?? ""
    timeZone = allDay ? "UTC" : event.time.timeZone ?? "UTC"
  }

  /// When it starts: an all-day one at the start of its day here.
  public var starts: Date? {
    allDay ? ISO8601.day(start) : ISO8601.date(start)
  }
}

/// A conversation's todos and events, from `GET /api/planning/:key`.
public struct LinkedPlanning: Decodable, Sendable, Hashable {
  public let todos: [LinkTodo]
  public let events: [PlanningEvent]
}

/// A Jira issue as the board or a search lists it, with only what the picker reads.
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

/// A pull request as the lists and searches show it, with only what the picker reads.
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

  /// Its repository's name and number, like `bookshop#12`.
  public var name: String { "\(repository.split(separator: "/").last.map(String.init) ?? repository)#\(number)" }

  /// Its stage and what that says, once GitHub has said where it stands.
  public var status: (label: String, stage: String)? {
    guard let statusLabel, let stage else { return nil }

    return (statusLabel, stage)
  }
}

/// Something the picker lists, which a tap links or takes off.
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

  /// What a place's links name it by: a ticket's key, a pull request's address, an item's id and so on.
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

  /// What a message about it calls it.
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

  /// `kind:value`, so a ticket key and a chat key can't be taken for each other.
  public var id: String { Self.id(kind, value) }

  public static func id(_ kind: LinkKind, _ value: String) -> String { "\(kind.rawValue):\(value)" }
}

/// What a place lets you link: tickets and pull requests (`work`, with `pulls` off for tickets
/// alone), events, this Visor's projects and a typed web link the picker finds itself; todos and
/// chats come from the place, which knows which it can take.
public struct LinkOffer: Decodable, Sendable {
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

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    work = try container.decodeIfPresent(Bool.self, forKey: .work) ?? false
    pulls = try container.decodeIfPresent(Bool.self, forKey: .pulls) ?? true
    events = try container.decodeIfPresent(Bool.self, forKey: .events) ?? false
    projects = try container.decodeIfPresent(Bool.self, forKey: .projects) ?? false
    web = try container.decodeIfPresent(Bool.self, forKey: .web) ?? false
    todos = try container.decodeIfPresent([LinkTodo].self, forKey: .todos)
    chats = try container.decodeIfPresent([LinkChat].self, forKey: .chats)
  }

  private enum CodingKeys: String, CodingKey { case work, pulls, events, projects, web, todos, chats }

  /// The kinds it offers, in the order the picker lists them.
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

  /// "Search tickets and pull requests", or just "Search" past the two kinds a phone's field fits.
  public var prompt: String { kinds.count > 2 ? "Search" : "Search \(Self.listed(kinds.map(\.many), last: "and"))" }

  /// "a, b or c" and "a, b and c".
  static func listed(_ words: [String], last: String) -> String {
    guard let final = words.last, words.count > 1 else { return words.first ?? "" }

    return "\(words.dropLast().joined(separator: ", ")) \(last) \(final)"
  }
}

extension LinkOffer {
  /// What a chat on this phone's own Visor can link: work, events and the owner's open todos.
  public static func own(_ todos: [OwnerTodo]) -> LinkOffer {
    LinkOffer(work: true, events: true, todos: todos.filter { !$0.done }.map(LinkTodo.init))
  }
}

/// What the searches found for what's typed, or suggest before anything is.
public struct FoundLinks: Decodable, Sendable {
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

/// One kind's rows in the picker.
public struct LinkGroup: Sendable, Identifiable {
  public let name: String
  public let kind: LinkKind
  public let items: [LinkChoice]

  public var id: LinkKind { kind }
}

extension LinkGroup {
  /// How many of a kind the picker suggests, before typing and from a search alike.
  public static var suggested: Int { Contract.shared.search.suggested }

  /// Every group the picker shows for what's typed, as the web's `linkGroups` makes them: the
  /// place's own lists filtered here, searches as found, and a key, pull request or web link typed
  /// whole that nothing found. A pasted link leads, a pull request's own row before the plain link.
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

  // A key or a pull request's address pasted whole links as it is, even when search can't find it.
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

/// Which rows a place lets a tap change, and what a tap does to what's linked.
public struct LinkRules: Sendable {
  /// What's linked, by `LinkChoice.id`.
  public var linked: Set<String>
  /// Kinds the place holds one of, so picking another replaces it, as a radio would.
  public var single: Set<LinkKind> = []
  /// What's linked in a way this place can't take off, like a todo linked through its event.
  public var locked: Set<String> = []
  /// Kinds that can take no more links, so only their linked rows can be picked.
  public var full: Set<LinkKind> = []

  public init(
    linked: Set<String>, single: Set<LinkKind> = [], locked: Set<String> = [], full: Set<LinkKind> = []
  ) {
    self.linked = linked
    self.single = single
    self.locked = locked
    self.full = full
  }

  /// The kinds whose links have reached what the server keeps of one kind.
  public static func full(_ counts: [LinkKind: Int]) -> Set<LinkKind> {
    Set(counts.filter { $0.value >= ServerLimits.server.links }.keys)
  }

  public func isLinked(_ choice: LinkChoice) -> Bool { linked.contains(choice.id) }

  public func isDisabled(_ choice: LinkChoice) -> Bool {
    locked.contains(choice.id) || (full.contains(choice.kind) && !isLinked(choice))
  }

  /// What's linked once `choice` is tapped: it taken off, or it added, in place of the one before
  /// for a kind the place holds one of.
  public func tapped(_ choice: LinkChoice) -> Set<String> {
    if isLinked(choice) { return linked.subtracting([choice.id]) }

    let prefix = "\(choice.kind.rawValue):"
    let kept = single.contains(choice.kind) ? linked.filter { !$0.hasPrefix(prefix) } : linked

    return kept.union([choice.id])
  }
}

/// A link a todo or event can keep, as `WebUrlsSchema` checks one: http or https, with a host, no
/// spaces, control characters or credentials, and no longer than the server takes.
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

/// A GitHub pull request's address, as `PULL_REQUEST_URL` reads one.
public enum PullRequestURL {
  /// Its owner, repository and number, when `text` is one whole.
  public static func parts(_ text: String) -> (owner: String, name: String, number: Int)? {
    guard let regex = Contract.regex(Contract.shared.pullRequestUrl), let match = text.wholeMatch(of: regex),
      match.count == 4, let owner = match[1].substring, let name = match[2].substring,
      let number = match[3].substring.flatMap({ Int($0) })
    else { return nil }

    return (String(owner), String(name), number)
  }
}
