import Foundation

// oxlint-disable-next-line visor/comments
/// The chat list's filters, as `CHAT_FILTERS` and `PROJECT_CHAT_FILTERS` in the web's `chats/filters.ts`
/// and `applyFilter` in `shared/filters/filters.ts` define them.
public enum ChatFilter: String, CaseIterable, Identifiable, Sendable {
  case working, yours, cron, discord, voice, heartbeat, memory, agent, linked

  public enum Group: CaseIterable, Sendable {
    case status, source, linked
  }

  public var id: String { rawValue }

  public var label: String {
    switch self {
    case .working: "Working"
    case .yours: "Yours"
    case .cron: "Crons"
    case .discord: "Discord"
    case .voice: "Voice"
    case .heartbeat: "Heartbeat"
    case .memory: "Memory reviews"
    case .agent: "From Visor"
    case .linked: "Linked"
    }
  }

  public var group: Group {
    switch self {
    case .working: .status
    case .linked: .linked
    default: .source
    }
  }

  // oxlint-disable-next-line visor/comments
  /// Working fits tickets too, as the web's global search takes it from the ticket filters; the rest
  /// only say what started a chat.
  public func keeps(_ item: Ticket) -> Bool {
    switch self {
    case .working: item.status == .running
    case .yours: item.isChat && item.origin == nil
    case .linked: item.isChat && (item.linkedTicket != nil || item.pullRequest != nil)
    default: item.isChat && item.origin == rawValue
    }
  }

  public static func apply(_ chosen: Set<ChatFilter>, to items: [Ticket]) -> [Ticket] {
    let groups = Group.allCases.map { group in chosen.filter { $0.group == group } }.filter { !$0.isEmpty }

    return items.filter { item in groups.allSatisfy { group in group.contains { $0.keeps(item) } } }
  }
}
