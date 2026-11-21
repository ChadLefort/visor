import Foundation

/// A value the server may grow new cases for, kept rather than failing the whole decode.
public protocol OpenEnum: RawRepresentable, Codable, Sendable, Hashable where RawValue == String {
  init(unknown: String)
}

extension OpenEnum {
  public init(from decoder: any Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)

    self = Self(rawValue: raw) ?? Self(unknown: raw)
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()

    try container.encode(rawValue)
  }
}

public enum TicketStatus: OpenEnum {
  case running, waiting, approval, blocked, stopped, completed
  case other(String)

  public init?(rawValue: String) {
    switch rawValue {
    case "running": self = .running
    case "waiting": self = .waiting
    case "approval": self = .approval
    case "blocked": self = .blocked
    case "stopped": self = .stopped
    case "completed": self = .completed
    default: return nil
    }
  }

  public init(unknown: String) { self = .other(unknown) }

  public var rawValue: String {
    switch self {
    case .running: "running"
    case .waiting: "waiting"
    case .approval: "approval"
    case .blocked: "blocked"
    case .stopped: "stopped"
    case .completed: "completed"
    case .other(let raw): raw
    }
  }
}

/// A kind of work; an unknown one from a newer server reads as general, so it still lists.
public enum TicketKind: String, Codable, Sendable {
  case coding, general, chat

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .general
  }
}

/// How staged work moves on; an unknown mode reads as manual, which never skips a decision.
public enum WorkflowMode: String, Codable, Sendable {
  case auto, manual

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .manual
  }
}

public struct TicketStage: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
}

public struct StageResult: Codable, Sendable, Hashable {
  public let stage: String
  public let outcome: String
  public let summary: String
  public let blockers: [String]?
  public let recordedAt: String

  public var completed: Bool { outcome == "completed" }
  public var skipped: Bool { outcome == "skipped" }
}

public struct PullRequest: Codable, Sendable, Hashable {
  public let number: Int
  public let url: String
}

public struct LinkedTicket: Codable, Sendable, Hashable {
  public let key: String
  public let summary: String?
}

/// A page or container linked to the work.
public struct ItemLink: Codable, Sendable, Hashable {
  /// url or container.
  public let kind: String
  public let target: String
  public let title: String?

  /// The page to open, when it's a page rather than a container.
  public var url: URL? { kind == "url" ? URL(string: target) : nil }
}

public struct RunPeer: Codable, Sendable, Hashable {
  public let url: String
  public let name: String
  public let key: String?
}

public struct RunWaiting: Codable, Sendable, Hashable {
  public let key: String
  public let summary: String
  public let kind: String
  public let since: String?
}

public struct RunOf: Codable, Sendable, Hashable {
  public let key: String
  public let summary: String
}

public struct RemoteWaiting: Codable, Sendable, Hashable {
  public struct Chat: Codable, Sendable, Hashable {
    public let key: String
    public let summary: String
  }

  public let instance: RunPeer
  public let chat: Chat
  public let kind: String
}

/// Where a ticket lives outside Visor, `TicketExternalLinksSchema`: Jira, GitHub and its repository.
public struct TicketLinks: Decodable, Sendable, Hashable {
  public struct Link: Decodable, Sendable, Hashable {
    public let state: String
    public let url: String?
    public let reason: String?

    /// The address, when it's there to open.
    public var available: URL? { state == "available" ? url.flatMap(URL.init(string:)) : nil }
  }

  public let jira: Link
  public let github: Link
  public let repository: Link
}

/// A chat, ticket or local task, as lists and the conversation show it.
public struct Ticket: Codable, Sendable, Hashable, Identifiable {
  public let key: String
  public let source: String
  public let kind: TicketKind
  public let summary: String
  public let description: String
  public let conversationId: String
  public let mode: WorkflowMode
  public let status: TicketStatus
  public let stage: String
  public let stages: [TicketStage]
  public let createdAt: String
  public let updatedAt: String
  public let results: [StageResult]
  public let completion: Completion?
  public let failure: Failure?
  public let unseenCompletion: Bool?
  public let question: String?
  public let snoozedUntil: String?
  public let archivedAt: String?
  public let blocker: String?
  public let repository: String?
  public let workspace: String?
  public let workspaceRuntime: String?
  public let branch: String?
  public let pullRequest: PullRequest?
  public let pullRequests: [PullRequest]?
  public let linkedTicket: LinkedTicket?
  /// Other Jira tickets the chat is linked to, after its primary one.
  public let linkedTickets: [LinkedTicket]?
  /// Pages and containers linked to the work.
  public let links: [ItemLink]?
  public let origin: String?
  public let provider: String?
  public let linkedFrom: JSONValue?
  public let remoteWaiting: RemoteWaiting?
  public let runOf: RunOf?
  public let runsWaiting: [RunWaiting]?
  public let repliedThere: Bool?
  public let lane: String?

  public struct Completion: Codable, Sendable, Hashable {
    public let id: String
    public let at: String
  }

  public struct Failure: Codable, Sendable, Hashable {
    public let message: String
    public let at: String
  }

  public var id: String { key }
  public var isChat: Bool { kind == .chat }

  /// The stage's name, or the id itself for one the stages no longer list.
  public func stageName(_ id: String) -> String {
    stages.first { $0.id == id }?.name ?? id.prefix(1).uppercased() + id.dropFirst()
  }

  public var stageName: String { stageName(stage) }

  /// Where the current stage comes in its workflow, for ordering a board by stage.
  public var stageIndex: Int? { stages.firstIndex { $0.id == stage } }

  /// The key a person reads, which a chat's generated key isn't.
  public var shownKey: String? { isChat ? linkedTicket?.key : key }

  public var needsDecision: Bool { status == .approval || status == .blocked }

  public var isArchived: Bool { archivedAt != nil }

  public var snoozed: Date? {
    guard let snoozedUntil, let date = ISO8601.date(snoozedUntil), date > .now else { return nil }

    return date
  }

  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }

  /// What it's doing or waiting on, in a few words, like "Branch · Needs approval".
  public var statusLine: String {
    switch status {
    case .approval: results.last.map { "\(stageName($0.stage)) done" } ?? "Needs approval"
    case .blocked: "Blocked in \(stageName)"
    case .running: isChat ? "Working" : stageName
    case .stopped: "Stopped"
    case .completed: "Done"
    case .waiting where question != nil: "Asked a question"
    case .waiting: isChat ? "Waiting for you" : "\(stageName) · waiting"
    case .other(let raw): raw
    }
  }
}

/// ISO 8601 dates with or without fractional seconds, as the server writes them.
public enum ISO8601 {
  public static func date(_ text: String) -> Date? {
    (try? Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
      ?? (try? Date(text, strategy: .iso8601))
  }

  /// An instant as the server's schemas take it, in UTC with milliseconds: `2026-11-21T07:00:00.000Z`.
  public static func string(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()

    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    return formatter.string(from: date)
  }
}
