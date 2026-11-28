import Foundation

/// Who said it; an unknown role from a newer server shows as a system note rather than failing.
public enum MessageRole: String, OpenEnum, Sendable {
  case user, assistant, tool, system

  public init(unknown: String) { self = .system }
}

public struct ImageAttachment: Codable, Sendable, Hashable {
  public let mimeType: String
  public let data: String

  public init(mimeType: String, data: String) {
    self.mimeType = mimeType
    self.data = data
  }
}

public struct Message: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let role: MessageRole
  public internal(set) var text: String
  public let toolName: String?
  public let toolCallId: String?
  public let toolPhase: String?
  public let toolArguments: String?
  public let source: String?
  public let workflow: Workflow?
  public let agent: String?
  public let error: Bool?
  public let images: [ImageAttachment]?
  /// A command the owner ran from the composer, with what it printed.
  public let shell: ShellCommand?
  /// What the model thought at this point of its turn, as a message of its own with no `text`.
  public let thinking: String?

  public struct ShellCommand: Decodable, Sendable, Hashable {
    public let command: String
    public let output: String
    public let status: String
    public let exitCode: Int?

    public var running: Bool { status == "running" }
  }

  public init(
    id: String, role: MessageRole, text: String, toolName: String? = nil, toolCallId: String? = nil,
    toolPhase: String? = nil, toolArguments: String? = nil, error: Bool? = nil, images: [ImageAttachment]? = nil
  ) {
    self.id = id
    self.role = role
    self.text = text
    self.toolName = toolName
    self.toolCallId = toolCallId
    self.toolPhase = toolPhase
    self.toolArguments = toolArguments
    source = nil
    workflow = nil
    agent = nil
    self.error = error
    self.images = images
    shell = nil
    thinking = nil
  }

  public struct Workflow: Decodable, Sendable, Hashable {
    public let stage: String
  }

  public var failed: Bool { error == true }

  func with(text: String) -> Message {
    var message = self

    message.text = text

    return message
  }

  /// The stage whose instructions a workflow message carries.
  public var workflowStage: String? { workflow?.stage }

  /// The stage instructions Visor sent the agent.
  public var isInstructions: Bool { source == "workflow" }

  /// A background subagent's report.
  public var isReport: Bool { source == "agent" }

  public var isToolCall: Bool { toolPhase == "call" }

  /// What a stage reported, from its `stage_report` call.
  public var stageReport: StageReport? {
    guard toolName == "stage_report", let fields = JSONValue.parse(toolArguments ?? "") else { return nil }

    return StageReport(
      stage: fields["stage"]?.string, outcome: fields["outcome"]?.string ?? "", summary: fields["summary"]?.string)
  }
}

/// A stage's `stage_report` call: how the stage went, in its own words.
public struct StageReport: Sendable, Hashable {
  public let stage: String?
  public let outcome: String
  public let summary: String?

  public var blocked: Bool { outcome == "blocked" }
}

/// A tool call still running, with what it has printed so far.
public struct LiveTool: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let arguments: String
  public let output: String
}

/// A question the chat's agent puts to the owner before it goes on, with the answers it offers.
public struct PermissionRequest: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let options: [AgentChoice]
}

extension PermissionRequest {
  /// What the answer that turns the question down is called, beside the options the agent offered.
  public static var decline: String { Contract.shared.permission.decline }
}

/// One of the answers an agent offers to its question.
public struct AgentChoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let label: String
}

public struct PendingMessage: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let text: String
  public let mode: String

  /// Steers the turn under way, rather than waiting for it to end.
  public var steers: Bool { mode == "steer" }
}

public enum ThinkingLevel: String, OpenEnum, Encodable, Sendable, CaseIterable {
  case off, minimal, low, medium, high, xhigh, max

  public init(unknown: String) { self = .medium }
}

public struct ModelOption: Decodable, Sendable, Hashable, Identifiable {
  public let provider: String
  public let id: String
  public let name: String
  public let thinkingLevels: [ThinkingLevel]
  public let fast: Bool?

  public var reference: String { "\(provider)/\(id)" }

  /// A short name for tight places, like "Opus 5.5" for "Claude Opus 5.5".
  public var shortName: String {
    name.hasPrefix("Claude ") ? String(name.dropFirst("Claude ".count)) : name
  }
}

public struct AgentStatus: Decodable, Sendable, Hashable {
  public struct Context: Decodable, Sendable, Hashable {
    public let tokens: Double?
    public let window: Double?
    /// Counted from the messages rather than reported by the provider.
    public let estimated: Bool?
    /// Why the figures aren't known, when they aren't.
    public let reason: String?
  }

  public let model: ModelOption
  public let thinkingLevel: ThinkingLevel
  public let fast: Bool
  public let context: Context?
  /// The account's limits with the model's provider, when Visor can read them.
  public let providerUsage: ProviderUsage?

  /// How full the context window is, from 0 to 100, when that's known.
  public var contextPercent: Double? {
    guard let tokens = context?.tokens, let window = context?.window, window > 0 else { return nil }

    return max(0, min(100, tokens / window * 100))
  }
}

public struct ConversationTodo: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let subject: String
  public let status: String
  public let detail: String?

  public var done: Bool { status == "completed" }
  public var working: Bool { status == "in_progress" }
}

public struct StageAgent: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let role: String
  public let assignment: String
  public let agentName: String?
  public let color: String?
  public let model: String?
  public let thinking: String?
  public let status: String
  public let summary: String?
  public let background: Bool?
  public let council: String?

  public var name: String { agentName.map { $0.prefix(1).uppercased() + $0.dropFirst() } ?? role.capitalized }
  public var running: Bool { status == "running" }
  public var blocked: Bool { status == "blocked" }
}

/// Where a run is, as `RUN_STATES` in `packages/shared/src/types.ts` names it.
public enum RunState: OpenEnum, Sendable, Hashable {
  case working, waiting, handedBack, stopped, failed, moved
  case other(String)

  public init?(rawValue: String) {
    switch rawValue {
    case "working": self = .working
    case "waiting": self = .waiting
    case "handed-back": self = .handedBack
    case "stopped": self = .stopped
    case "failed": self = .failed
    case "moved": self = .moved
    default: return nil
    }
  }

  public init(unknown: String) { self = .other(unknown) }

  public var rawValue: String {
    switch self {
    case .working: "working"
    case .waiting: "waiting"
    case .handedBack: "handed-back"
    case .stopped: "stopped"
    case .failed: "failed"
    case .moved: "moved"
    case .other(let raw): raw
    }
  }
}

public struct Run: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let title: String
  public let state: RunState
  public let waiting: String?
  public let stage: String?
  public let project: String?
  public let branch: String?
  public let instance: RunPeer?
  public let note: String?
  public let stopsAfter: String?

  public var id: String { key }
  /// Working, or waiting on something before it goes on.
  public var active: Bool { state == .working || state == .waiting }

  /// How its state reads, as the web's `runStatus` words it: why it waits, like "Asks a question".
  public var stateLabel: String {
    let runs = Contract.shared.runs

    if state == .waiting, let words = waiting.flatMap({ runs.waiting[$0] }) {
      return words.prefix(1).uppercased() + words.dropFirst()
    }

    return runs.labels[state.rawValue] ?? state.rawValue.capitalized
  }
}

/// How each state of a run reads, and why one waits, from `packages/shared/src/orchestration.ts`.
struct RunWords: Decodable, Sendable {
  let labels: [String: String]
  let waiting: [String: String]
}

public struct Split: Decodable, Sendable, Hashable {
  public let mode: String
  public let runs: [Run]
}

public struct ResponseActivity: Decodable, Sendable, Hashable {
  public let id: String
  public let since: String?
  /// When a failed request to the model is tried again.
  public let retryAt: String?
}

/// A conversation as `GET /api/tickets/:key/events` streams it.
public struct ConversationSnapshot: Decodable, Sendable, Hashable {
  public var responseActivity: ResponseActivity?
  public var agents: [StageAgent]?
  public var todos: [ConversationTodo]?
  public var split: Split?
  public var agent: AgentStatus
  public var ticket: Ticket
  public var messages: [Message]
  public var earlier: Bool?
  public var partial: String
  /// The thinking streaming in, while Settings shows thinking.
  public var partialThinking: String?
  public var tools: [LiveTool]
  /// What the chat's agent asks the owner before it goes on.
  public var permission: PermissionRequest?
  public var pending: [PendingMessage]

  /// Whether a reply is under way.
  public var responding: Bool { responseActivity != nil || !partial.isEmpty || !tools.isEmpty }
}

/// An account's usage with a model provider, as the status line reads it.
public struct ProviderUsage: Decodable, Sendable, Hashable {
  public struct Account: Decodable, Sendable, Hashable {
    public let label: String?
    public let status: String
    public let limits: [Limit]?
    public let readings: [Reading]?
  }

  public struct Limit: Decodable, Sendable, Hashable, Identifiable {
    public let label: String
    public let percentage: Double?
    /// When it resets as the server words it, like `↻ Nov 7, 5:00 AM`, when that's known.
    public let resetText: String?
    /// Its amounts as the server words them, like `$6.00 of $10.00 used`, when it has any.
    public let amountLabel: String?

    public var id: String { label }
  }

  /// Something an account reports beside its limits, with its value as the server words it.
  public struct Reading: Decodable, Sendable, Hashable {
    public let label: String
    public let valueLabel: String
  }

  public struct Meter: Decodable, Sendable, Hashable {
    public let label: String
    public let percentage: Double
  }

  public let state: String
  public let providerId: String?
  public let account: Account?
  /// None from a Visor too old to say.
  public let primary: Meter?

  /// Whether Visor can read this provider's usage at all.
  public var available: Bool { state != "unavailable" }

  /// Whether the account answered with its limits.
  public var answered: Bool { account?.status == "success" }
}
