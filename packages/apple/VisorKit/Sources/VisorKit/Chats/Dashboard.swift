import Foundation

public struct Project: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String
  public let color: String?
  public let icon: String?
  public let iconVersion: String?
  public let workflow: String?
  public let worktreeFolder: String?
  public let memoryBudget: Int?
  public let vm: String?

  public var id: String { path }

  public init(path: String) {
    self.init(path: path, name: ProjectGroups.repositoryName(path))
  }

  init(
    path: String, name: String, color: String? = nil, icon: String? = nil, iconVersion: String? = nil,
    workflow: String? = nil, worktreeFolder: String? = nil, memoryBudget: Int? = nil, vm: String? = nil
  ) {
    self.path = path
    self.name = name
    self.color = color
    self.icon = icon
    self.iconVersion = iconVersion
    self.workflow = workflow
    self.worktreeFolder = worktreeFolder
    self.memoryBudget = memoryBudget
    self.vm = vm
  }
}

public struct RefusedProject: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String
  public let reason: String

  public var id: String { path }
}

public struct Dashboard: Decodable, Sendable, Hashable {
  public struct Speech: Decodable, Sendable, Hashable {
    public let speaking: Bool
    public let listen: Bool
    public let voice: String
  }

  public internal(set) var tickets: [Ticket] {
    didSet { conversationIndex = ConversationIndex(tickets: tickets, chats: chats) }
  }
  public internal(set) var chats: [Ticket]? {
    didSet { conversationIndex = ConversationIndex(tickets: tickets, chats: chats) }
  }
  public internal(set) var archivedCount: Int
  public let projects: [Project]?
  public let speech: Speech?
  public let appearance: Appearance?
  public let homeAssistant: HomeAssistantStatus?
  public let discord: DiscordSettings.Status?
  public let crons: [Cron]?
  public internal(set) var todos: [OwnerTodo]?
  public let home: Home?
  let upcoming: CalendarSources?
  public let sidebar: Sidebar?
  let browser: Browser?
  public var pins: [Pin]?
  public var sections: [Section]?
  public let localTasks: [LocalTask]?
  public let scripts: Scripts?
  let keybindings: [String: JSONValue]?
  let vim: Bool?
  let clearedNotices: [String]?
  public let jira: JiraState?
  public let refusedProjects: [RefusedProject]
  public let modelMarks: [ModelMark]
  public let newRelease: NewRelease?
  private var conversationIndex: ConversationIndex

  private enum CodingKeys: String, CodingKey {
    case tickets, chats, archivedCount, projects, speech, appearance, homeAssistant, discord, crons, todos, home,
      upcoming,
      sidebar,
      browser, pins,
      sections, localTasks, scripts, keybindings, vim, clearedNotices, jira, refusedProjects, modelAvailability,
      newRelease
  }

  private struct ModelAvailability: Decodable { let marks: [ModelMark] }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let tickets = try container.decode([Ticket].self, forKey: .tickets)
    let chats = try container.decodeIfPresent([Ticket].self, forKey: .chats)

    self.tickets = tickets
    self.chats = chats
    archivedCount = try container.decode(Int.self, forKey: .archivedCount)
    projects = try container.decodeIfPresent([Project].self, forKey: .projects)
    speech = try container.decodeIfPresent(Speech.self, forKey: .speech)
    appearance = try container.decodeIfPresent(Appearance.self, forKey: .appearance)
    homeAssistant = try container.decodeIfPresent(HomeAssistantStatus.self, forKey: .homeAssistant)
    discord = try container.decodeIfPresent(DiscordSettings.Status.self, forKey: .discord)
    crons = try container.decodeIfPresent([Cron].self, forKey: .crons)
    todos = try container.decodeIfPresent([OwnerTodo].self, forKey: .todos)
    home = try container.decodeIfPresent(Home.self, forKey: .home)
    upcoming = try container.decodeIfPresent(CalendarSources.self, forKey: .upcoming)
    sidebar = try container.decodeIfPresent(Sidebar.self, forKey: .sidebar)
    browser = try container.decodeIfPresent(Browser.self, forKey: .browser)
    pins = try container.decodeIfPresent([Pin].self, forKey: .pins)
    sections = try container.decodeIfPresent([Section].self, forKey: .sections)
    localTasks = try container.decodeIfPresent([LocalTask].self, forKey: .localTasks)
    scripts = try container.decodeIfPresent(Scripts.self, forKey: .scripts)
    keybindings = try container.decodeIfPresent([String: JSONValue].self, forKey: .keybindings)
    vim = try container.decodeIfPresent(Bool.self, forKey: .vim)
    clearedNotices = try container.decodeIfPresent([String].self, forKey: .clearedNotices)
    jira = try container.decodeIfPresent(JiraState.self, forKey: .jira)
    refusedProjects = try container.decodeIfPresent([RefusedProject].self, forKey: .refusedProjects) ?? []
    modelMarks = try container.decodeIfPresent(ModelAvailability.self, forKey: .modelAvailability)?.marks ?? []
    newRelease = try container.decodeIfPresent(NewRelease.self, forKey: .newRelease)
    conversationIndex = ConversationIndex(tickets: tickets, chats: chats)
  }

  public var keyPreferences: KeyPreferences { KeyPreferences(saved: keybindings ?? [:], vim: vim == true) }

  public struct Scripts: Decodable, Sendable, Hashable {
    public let folder: String
    public let names: [String]
  }

  public struct Pin: Codable, Sendable, Hashable {
    public let kind: String
    public let key: String?
    public let path: String?

    private static let projectPrefix = "project:"

    public static func item(_ key: String) -> Self { Self(kind: "item", key: key, path: nil) }

    public static func project(_ path: String) -> Self { Self(kind: "project", key: nil, path: path) }

    public static func id(ofProject path: String) -> String { projectPrefix + path }

    public init(id: String) {
      self =
        id.hasPrefix(Self.projectPrefix) ? .project(String(id.dropFirst(Self.projectPrefix.count))) : .item(id)
    }

    init(kind: String, key: String?, path: String?) {
      self.kind = kind
      self.key = key
      self.path = path
    }

    public var id: String { path.map(Self.id(ofProject:)) ?? key ?? "" }
  }

  public func pinned(_ key: String) -> Bool { pinnedKeys.contains(key) }

  public func pinned(among items: [Ticket]) -> [Ticket] {
    pinnedKeys.compactMap { key in items.first { $0.key == key } }
  }

  public var pinnedProjects: [String] { pins?.compactMap(\.path) ?? [] }

  private var pinnedKeys: [String] { pins?.compactMap { $0.kind == "item" ? $0.key : nil } ?? [] }

  public struct Sidebar: Decodable, Sendable, Hashable {
    public let order: [String]?
    public let off: [String]?
  }

  struct Browser: Decodable, Sendable, Hashable {
    let searchEngine: String?
    let sections: [JSONValue]?
    let favorites: [JSONValue]?
  }

  public var searchEngine: SearchEngine { .saved(browser?.searchEngine) }

  public var newTabSections: [NewTab.Section] { NewTab.sections(browser?.sections) }

  public var favorites: [Favorite] { Favorite.saved(browser?.favorites) }

  public struct Home: Decodable, Sendable, Hashable {
    public let cards: [JSONValue]?
    public let usage: String?
  }

  public struct JiraState: Decodable, Sendable, Hashable {
    public struct Candidate: Decodable, Sendable, Hashable, Identifiable {
      public let key: String
      public let summary: String

      public var id: String { key }
    }

    public let enabled: Bool?
    public let baseline: Bool?
    public let lastPoll: String?
    /// A Jira API token is set, so the Jira view can read issues.
    public let panel: Bool?
    public let candidates: [Candidate]?
    let error: String?
    let waiting: String?

    public var troubles: [String] { [error, waiting].compactMap { $0.map { "Jira sync: \($0)" } } }
  }

  public struct HomeAssistantStatus: Decodable, Sendable, Hashable {
    public let connected: Bool
    public let location: String?
  }

  public struct Appearance: Decodable, Sendable, Hashable {
    public let theme: String
    public let custom: [VisorTheme]?
    public let messageSides: Bool?
    public let sidebarDensity: String?
    public let background: String?
  }

  public var theme: ThemeChoice {
    ThemeChoice(id: appearance?.theme ?? ThemeChoice.defaultId, among: (appearance?.custom ?? []) + VisorTheme.builtIn)
      ?? .picked(.oneDark)
  }

  public var messageSides: Bool { appearance?.messageSides == true }

  public var background: PageBackground { appearance?.background.flatMap(PageBackground.init) ?? .dots }

  public var compactSidebar: Bool { appearance?.sidebarDensity != "comfortable" }

  public init(tickets: [Ticket], chats: [Ticket]? = nil, archivedCount: Int = 0) {
    self.tickets = tickets
    self.chats = chats
    self.archivedCount = archivedCount
    projects = nil
    speech = nil
    appearance = nil
    homeAssistant = nil
    discord = nil
    crons = nil
    todos = nil
    home = nil
    upcoming = nil
    jira = nil
    refusedProjects = []
    modelMarks = []
    newRelease = nil
    sidebar = nil
    browser = nil
    pins = nil
    sections = nil
    localTasks = nil
    scripts = nil
    keybindings = nil
    vim = nil
    clearedNotices = nil
    conversationIndex = ConversationIndex(tickets: tickets, chats: chats)
  }

  public var conversations: [Ticket] { conversationIndex.all }

  public func conversation(_ key: String) -> Ticket? {
    conversationIndex.byKey[key]
  }

  public func runs(of key: String) -> [Ticket] { conversationIndex.runs[key] ?? [] }

  public func knownProject(at path: String?) -> Project? {
    guard let path else { return nil }

    return projects?.first { $0.path == path }
  }

  public func project(at path: String?) -> Project? {
    guard let path else { return nil }

    return knownProject(at: path) ?? Project(path: path)
  }

  public var linkedTicketKeys: Set<String> {
    Set(conversations.flatMap { item in (item.isRun(of: item.key) ? [item.key] : []) + item.chatTickets.map(\.key) })
  }

  public var running: [Ticket] {
    conversations.filter { $0.status == .running && !$0.isArchived }.newestFirst
  }
}

private struct ConversationIndex: Sendable, Hashable {
  let all: [Ticket]
  let byKey: [String: Ticket]
  let runs: [String: [Ticket]]

  init(tickets: [Ticket], chats: [Ticket]?) {
    let all = tickets + (chats ?? [])
    var byKey: [String: Ticket] = [:]
    byKey.reserveCapacity(all.count)

    for item in all where byKey[item.key] == nil {
      byKey[item.key] = item
    }

    self.all = all
    self.byKey = byKey
    runs = Dictionary(grouping: all.filter { $0.runOf != nil && !$0.isArchived }) { $0.runOf?.key ?? "" }
      .mapValues { $0.sorted { $0.createdAt < $1.createdAt } }
  }

  static func == (lhs: Self, rhs: Self) -> Bool { true }

  func hash(into hasher: inout Hasher) {}
}
