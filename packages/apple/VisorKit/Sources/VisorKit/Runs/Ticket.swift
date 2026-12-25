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

public enum TicketKind: String, OpenEnum, Sendable, CaseIterable {
  case coding, general, chat

  public init(unknown: String) { self = .general }

  public var label: String { Contract.shared.ticketKinds[rawValue]?.label ?? rawValue }

  public var hasStages: Bool { Contract.shared.ticketKinds[rawValue]?.stages != "none" }

  public var hasPlanningStep: Bool { Contract.shared.ticketKinds[rawValue]?.stages == "all" }
}

struct TicketKindRules: Decodable, Sendable {
  let label: String
  let stages: String
}

public struct RuntimeWords: Decodable, Sendable {
  public let label: String
  public let description: String
  let needsVm: Bool?
}

public enum WorkspaceRuntime: String, Sendable, CaseIterable {
  case host, vm

  private var words: RuntimeWords? { Contract.shared.startRuntimes[rawValue] }

  public var title: String { words?.label ?? rawValue }
  public var detail: String { words?.description ?? "" }

  public var symbol: String {
    switch self {
    case .host: "laptopcomputer"
    case .vm: "server.rack"
    }
  }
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
  public struct Part: Decodable, Sendable, Hashable {
    public let pullRequest: PullRequest?
  }

  public let stage: String
  public let outcome: String
  public let summary: String
  public let blockers: [String]?
  public let returnedTo: String?
  public let recordedAt: String
  public let part: Part?

  public var completed: Bool { outcome == "completed" }
  public var skipped: Bool { outcome == "skipped" }
}

public struct PullRequest: Decodable, Sendable, Hashable {
  public let number: Int
  public let url: String
  public let guidedReview: Bool?
}

public struct LinkedTicket: Decodable, Sendable, Hashable {
  public let key: String
  public let summary: String?
}

public struct ItemLink: Decodable, Sendable, Hashable {
  /// url or container.
  public let kind: String
  public let target: String
  public let title: String?

  public var url: URL? { kind == "url" ? URL(string: target) : nil }
}

public struct RunPeer: Decodable, Sendable, Hashable {
  public let url: String
  public let name: String
  public let key: String?

  public var machine: String { RunsIn.machine(url) }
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

public struct TicketLinks: Decodable, Sendable, Hashable {
  public struct Link: Decodable, Sendable, Hashable {
    public let state: String
    public let url: String?
    public let reason: String?

    public var available: URL? { state == "available" ? url.flatMap(URL.init(string:)) : nil }
  }

  public let jira: Link
  public let github: Link
  public let repository: Link
  public let linkedJira: [String: Link]?
}

public struct TicketBrowser: Decodable, Sendable, Hashable {
  public struct Tab: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let url: String
    public let title: String
    public let favicon: String?
  }

  public let id: String
  public let url: String
  public let tabs: [Tab]
  public let active: String
}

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
  public internal(set) var unseenCompletion: Bool?
  public let question: String?
  public let dismissedReplies: String?
  public let snoozedUntil: String?
  public let archivedAt: String?
  public let blocker: String?
  public let repository: String?
  public let workspace: String?
  public let workspaceRuntime: String?
  public let vm: String?
  public let vmState: VmState?
  public let starting: Starting?
  public let workspaceMode: String?
  public let branch: String?
  public let pullRequest: PullRequest?
  public let pullRequests: [PullRequest]?
  public let linkedTicket: LinkedTicket?
  public let linkedTickets: [LinkedTicket]?
  public let links: [ItemLink]?
  public let origin: String?
  public let provider: String?
  public let remoteWaiting: RemoteWaiting?
  public let lane: String?
  public let runOf: RunOf?
  public let runs: [RunRow]?
  public let runsWaiting: [RunWaiting]?
  public let browser: TicketBrowser?

  public struct Starting: Decodable, Sendable, Hashable {
    public let message: String
    public let error: String?
  }

  public struct RunOf: Decodable, Sendable, Hashable {
    public let key: String
    public let state: RunState?
  }

  public struct RunRow: Decodable, Sendable, Hashable {
    public let key: String
    public let title: String
    public let state: RunState
    public let instance: RunPeer?
    public let provider: String?
  }

  public struct RunWaiting: Decodable, Sendable, Hashable {
    public let key: String
    public let summary: String
    public let kind: String
    public let since: String?
  }

  public struct Completion: Decodable, Sendable, Hashable {
    public let id: String
    public let at: String
  }

  public struct Failure: Decodable, Sendable, Hashable {
    public let message: String
    public let at: String
    let signIn: Bool?

    public var needsSignIn: Bool { signIn == true }

    public var advice: String {
      let advice = Sentences.shared.failureAdvice

      return needsSignIn ? advice.signIn : advice.again
    }
  }

  public var id: String { key }
  public var isChat: Bool { kind == .chat }
  public var isLocal: Bool { source == "local" }

  public func stageName(_ id: String) -> String {
    stages.first { $0.id == id }?.name ?? Self.fallbackStageName(id)
  }

  public static func fallbackStageName(_ id: String) -> String { id.prefix(1).uppercased() + id.dropFirst() }

  public var stageName: String { stageName(stage) }

  public var stageIndex: Int? { stages.firstIndex { $0.id == stage } }

  public var shownKey: String? { isChat || isLocal ? linkedTicket?.key : key }

  public var isArchived: Bool { archivedAt != nil }

  public var checkout: String? { workspace ?? (isChat ? repository : nil) }

  public var runsInVm: Bool { workspaceRuntime == WorkspaceRuntime.vm.rawValue }

  public var vmFolder: String? { runsInVm ? vm ?? workspace : nil }

  public var chatTickets: [LinkedTicket] {
    var seen = Set<String>()

    return ([linkedTicket].compactMap { $0 } + (linkedTickets ?? [])).filter { seen.insert($0.key).inserted }
  }

  public var pulls: [PullRequest] { pullRequests ?? [pullRequest].compactMap { $0 } }

  /// The pull requests of its finished stacked parts, which are its history and can't be unlinked.
  public var partPulls: [String] { results.compactMap { $0.part?.pullRequest?.url } }

  public func isRun(of jiraKey: String) -> Bool { source == "jira" && key == jiraKey }

  public var snoozed: Date? {
    guard let snoozedUntil, let date = ISO8601.date(snoozedUntil), date > .now else { return nil }

    return date
  }

  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }

  /// What it's doing or waiting on, in a few words, as `statusLine` in `packages/shared/src/needs-you/needs-you-words.ts`
  /// words it, with the cases both run in `status-lines.fixtures.json`.
  public var statusLine: String {
    switch status {
    case .approval: results.last.map { "\(stageName($0.stage)) \($0.outcome)" } ?? "Waiting for approval"
    case .blocked: "Blocked in \(stageName)"
    case .running: isChat ? "Working" : stageName
    case .stopped: "Stopped"
    case .completed: "Finished"
    case .waiting where question != nil: "Asked a question"
    case .waiting: isChat ? "Replied" : "\(stageName) · replied"
    case .other(let raw): raw
    }
  }

  public var runningDetail: String {
    [shownKey, isChat ? nil : stageName].compactMap { $0 }.joined(separator: " · ")
  }
}

extension Sequence<Ticket> {
  public var newestFirst: [Ticket] { map { ($0, $0.updated) }.sorted { $0.1 > $1.1 }.map(\.0) }
}
