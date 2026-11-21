import Foundation

public struct Project: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String
  public let color: String?
  public let workflow: String?

  public var id: String { path }

  /// A project by its folder alone, as a todo names one this Visor no longer lists.
  public init(path: String) {
    self.path = path
    name = URL(fileURLWithPath: path).lastPathComponent
    color = nil
    workflow = nil
  }
}

public struct Todo: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String?
  public let subject: String?
  public let due: String?
  public let completedAt: String?

  public var text: String { title ?? subject ?? "" }
}

/// Open work and what the app needs around it, from `GET /api/events`.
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
  /// Present once Home Assistant's address and token are saved.
  public let homeAssistant: HomeAssistantStatus?
  public let crons: [Cron]?
  /// Present once a Discord bot token is saved in Settings.
  public let discord: DiscordStatus?
  /// The owner's open todos in list order, and ones done in the last week.
  public let todos: [OwnerTodo]?
  /// Home's cards as Customize Home saved them; none until the owner arranges them.
  public let home: Home?
  /// The web rail's order and the views turned off in its Settings, Sidebar.
  public let sidebar: Sidebar?
  /// Chats, tickets and projects kept at the top of the sidebar, in the order they were pinned.
  public let pins: [Pin]?

  public struct Pin: Decodable, Sendable, Hashable {
    /// item or project.
    public let kind: String
    public let key: String?
    public let path: String?
  }

  /// Whether a conversation is pinned.
  public func pinned(_ key: String) -> Bool { pins?.contains { $0.kind == "item" && $0.key == key } ?? false }

  public struct Sidebar: Decodable, Sendable, Hashable {
    public let order: [String]?
    public let off: [String]?
  }

  public struct Home: Decodable, Sendable, Hashable {
    public let cards: [JSONValue]?
  }

  public let jira: JiraState?

  /// Whether Jira can be read, and the assigned tickets ready to start.
  public struct JiraState: Decodable, Sendable, Hashable {
    public struct Candidate: Decodable, Sendable, Hashable {
      public let key: String
      public let summary: String
    }

    /// A Jira API token is set, so the Jira view can read issues.
    public let panel: Bool?
    /// Assigned tickets in a building lane that aren't on the board yet, which Start runs.
    public let candidates: [Candidate]?
  }

  public struct HomeAssistantStatus: Decodable, Sendable, Hashable {
    public let connected: Bool
    public let location: String?
  }

  /// The owner's theme in Visor, and the themes they made.
  public struct Appearance: Decodable, Sendable, Hashable {
    public let theme: String
    public let custom: [VisorTheme]?
  }

  /// The theme Visor draws with: the chosen one, or One Dark when it's gone.
  public var theme: VisorTheme {
    let id = appearance?.theme

    return appearance?.custom?.first { $0.id == id } ?? VisorTheme.builtIn.first { $0.id == id } ?? .oneDark
  }

  public init(tickets: [Ticket], chats: [Ticket]? = nil, archivedCount: Int = 0) {
    self.tickets = tickets
    self.chats = chats
    self.archivedCount = archivedCount
    projects = nil
    speech = nil
    appearance = nil
    homeAssistant = nil
    crons = nil
    discord = nil
    todos = nil
    home = nil
    jira = nil
    sidebar = nil
    pins = nil
  }

  public var conversations: [Ticket] { tickets + (chats ?? []) }

  public func conversation(_ key: String) -> Ticket? {
    conversations.first { $0.key == key }
  }

  /// What's working now, newest first.
  public var running: [Ticket] {
    conversations.filter { $0.status == .running && !$0.isArchived }.sorted { $0.updated > $1.updated }
  }
}
