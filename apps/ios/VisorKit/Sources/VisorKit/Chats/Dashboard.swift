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

  public var id: String { path }

  public init(path: String) {
    self.init(path: path, name: ProjectGroups.repositoryName(path))
  }

  init(
    path: String, name: String, color: String? = nil, icon: String? = nil, iconVersion: String? = nil,
    workflow: String? = nil, worktreeFolder: String? = nil, memoryBudget: Int? = nil
  ) {
    self.path = path
    self.name = name
    self.color = color
    self.icon = icon
    self.iconVersion = iconVersion
    self.workflow = workflow
    self.worktreeFolder = worktreeFolder
    self.memoryBudget = memoryBudget
  }
}

public struct Dashboard: Decodable, Sendable, Hashable {
  public struct Speech: Decodable, Sendable, Hashable {
    public let speaking: Bool
    public let listen: Bool
    public let voice: String
  }

  public let tickets: [Ticket]
  public let chats: [Ticket]?
  public let archivedCount: Int
  public let projects: [Project]?
  public let speech: Speech?
  public let appearance: Appearance?
  public let homeAssistant: HomeAssistantStatus?
  public let crons: [Cron]?
  public let todos: [OwnerTodo]?
  public let home: Home?
  public let sidebar: Sidebar?
  public var pins: [Pin]?
  public var sections: [Section]?
  public let localTasks: [LocalTask]?
  public let scripts: Scripts?
  let keybindings: [String: JSONValue]?
  let vim: Bool?
  let clearedNotices: [String]?

  public var keyPreferences: KeyPreferences { KeyPreferences(saved: keybindings ?? [:], vim: vim == true) }

  public struct Scripts: Decodable, Sendable, Hashable {
    public let folder: String
    public let names: [String]
  }

  public struct Pin: Codable, Sendable, Hashable {
    public let kind: String
    public let key: String?
    public let path: String?

    static func item(_ key: String) -> Self { Self(kind: "item", key: key, path: nil) }
  }

  public func pinned(_ key: String) -> Bool { pinnedKeys.contains(key) }

  public func pinned(among items: [Ticket]) -> [Ticket] {
    pinnedKeys.compactMap { key in items.first { $0.key == key } }
  }

  private var pinnedKeys: [String] { pins?.compactMap { $0.kind == "item" ? $0.key : nil } ?? [] }

  public struct Sidebar: Decodable, Sendable, Hashable {
    public let order: [String]?
    public let off: [String]?
  }

  public struct Home: Decodable, Sendable, Hashable {
    public let cards: [JSONValue]?
    public let usage: String?
  }

  public let jira: JiraState?

  public struct JiraState: Decodable, Sendable, Hashable {
    public struct Candidate: Decodable, Sendable, Hashable, Identifiable {
      public let key: String
      public let summary: String

      public var id: String { key }
    }

    /// A Jira API token is set, so the Jira view can read issues.
    public let panel: Bool?
    public let candidates: [Candidate]?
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
  }

  public var theme: VisorTheme {
    let id = appearance?.theme

    return appearance?.custom?.first { $0.id == id } ?? VisorTheme.builtIn.first { $0.id == id } ?? .oneDark
  }

  public var messageSides: Bool { appearance?.messageSides == true }

  public var compactSidebar: Bool { appearance?.sidebarDensity != "comfortable" }

  public init(tickets: [Ticket], chats: [Ticket]? = nil, archivedCount: Int = 0) {
    self.tickets = tickets
    self.chats = chats
    self.archivedCount = archivedCount
    projects = nil
    speech = nil
    appearance = nil
    homeAssistant = nil
    crons = nil
    todos = nil
    home = nil
    jira = nil
    sidebar = nil
    pins = nil
    sections = nil
    localTasks = nil
    scripts = nil
    keybindings = nil
    vim = nil
    clearedNotices = nil
  }

  public var conversations: [Ticket] { tickets + (chats ?? []) }

  public func conversation(_ key: String) -> Ticket? {
    conversations.first { $0.key == key }
  }

  public var linkedTicketKeys: Set<String> {
    Set(conversations.flatMap { item in (item.isRun(of: item.key) ? [item.key] : []) + item.chatTickets.map(\.key) })
  }

  public var running: [Ticket] {
    conversations.filter { $0.status == .running && !$0.isArchived }.newestFirst
  }
}
