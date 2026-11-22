import Foundation

public enum TicketStatus: OpenEnum, Sendable, Hashable {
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
public enum TicketKind: String, OpenEnum, Sendable {
  case coding, general, chat

  public init(unknown: String) { self = .general }
}

/// Where a ticket's workspace runs: on this machine, or in its dev container.
public enum WorkspaceRuntime: String, Sendable, CaseIterable {
  case host, container
}

/// How staged work moves on; an unknown mode reads as manual, which never skips a decision.
public enum WorkflowMode: String, OpenEnum, Sendable, CaseIterable {
  case auto, manual

  public init(unknown: String) { self = .manual }
}

public struct TicketStage: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
}

public struct StageResult: Decodable, Sendable, Hashable {
  /// The part a return that starts the next one just finished.
  public struct Part: Decodable, Sendable, Hashable {
    public let pullRequest: PullRequest?
  }

  public let stage: String
  public let outcome: String
  public let summary: String
  public let blockers: [String]?
  public let recordedAt: String
  public let part: Part?

  public var completed: Bool { outcome == "completed" }
  public var skipped: Bool { outcome == "skipped" }
}

public struct PullRequest: Decodable, Sendable, Hashable {
  public let number: Int
  public let url: String
}

public struct LinkedTicket: Decodable, Sendable, Hashable {
  public let key: String
  public let summary: String?
}

/// A page or container linked to the work.
public struct ItemLink: Decodable, Sendable, Hashable {
  /// url or container.
  public let kind: String
  public let target: String
  public let title: String?

  /// The page to open, when it's a page rather than a container.
  public var url: URL? { kind == "url" ? URL(string: target) : nil }
}

public struct RunPeer: Decodable, Sendable, Hashable {
  public let url: String
  public let name: String
  public let key: String?
}

public struct RemoteWaiting: Decodable, Sendable, Hashable {
  public struct Chat: Decodable, Sendable, Hashable {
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
  /// A chat's Jira tickets' pages, by key.
  public let linkedJira: [String: Link]?
}

/// A chat, ticket or local task, as lists and the conversation show it.
public struct Ticket: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let source: String
  public let kind: TicketKind
  public let summary: String
  public let description: String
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
  public let remoteWaiting: RemoteWaiting?
  public let lane: String?
  /// The conversation that started it as one of the runs of its split.
  public let runOf: RunOf?

  public struct RunOf: Decodable, Sendable, Hashable {
    public let key: String
  }

  public struct Completion: Decodable, Sendable, Hashable {
    public let id: String
    public let at: String
  }

  public struct Failure: Decodable, Sendable, Hashable {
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

  public var isArchived: Bool { archivedAt != nil }

  /// Every Jira ticket the chat links, its primary first and each once.
  public var chatTickets: [LinkedTicket] {
    var seen = Set<String>()

    return ([linkedTicket].compactMap { $0 } + (linkedTickets ?? [])).filter { seen.insert($0.key).inserted }
  }

  public var pulls: [PullRequest] { pullRequests ?? [pullRequest].compactMap { $0 } }

  /// The pull requests of its finished stacked parts, which are its history and can't be unlinked.
  public var partPulls: [String] { results.compactMap { $0.part?.pullRequest?.url } }

  /// Whether it's the run Jira started for this issue, which stays linked to it.
  public func isRun(of jiraKey: String) -> Bool { source == "jira" && key == jiraKey }

  public var snoozed: Date? {
    guard let snoozedUntil, let date = ISO8601.date(snoozedUntil), date > .now else { return nil }

    return date
  }

  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }

  /// What it's doing or waiting on, in a few words, as `statusLine` in `packages/shared/src/needs-you-words.ts`
  /// words it, with the cases both run in `status-lines.fixtures.json`.
  public var statusLine: String {
    switch status {
    case .approval: results.last.map { "\(stageName($0.stage)) \($0.outcome)" } ?? "Waiting for approval"
    case .blocked: "Blocked in \(stageName)"
    case .running: isChat ? "Working" : stageName
    case .stopped: "Stopped"
    case .completed: "Done"
    case .waiting where question != nil: "Asked a question"
    case .waiting: isChat ? "Waiting for you" : "\(stageName) · waiting"
    case .other(let raw): raw
    }
  }

  /// A run's key and stage, under its title wherever it shows as running; a chat has neither.
  public var runningDetail: String {
    [shownKey, isChat ? nil : stageName].compactMap { $0 }.joined(separator: " · ")
  }
}

extension Sequence<Ticket> {
  /// The most recently updated first, as every list of conversations orders them.
  public var newestFirst: [Ticket] { sorted { $0.updated > $1.updated } }
}
