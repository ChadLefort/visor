import Foundation

/// Who said it; an unknown role from a newer server shows as a system note rather than failing.
public enum MessageRole: String, Codable, Sendable {
  case user, assistant, tool, system

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .system
  }
}

public struct ImageAttachment: Codable, Sendable, Hashable {
  public let mimeType: String
  public let data: String

  public init(mimeType: String, data: String) {
    self.mimeType = mimeType
    self.data = data
  }
}

public struct Message: Codable, Sendable, Hashable, Identifiable {
  public struct ToolEdit: Codable, Sendable, Hashable {
    public let patch: String
    public let line: Int?
  }

  public let id: String
  public let role: MessageRole
  public internal(set) var text: String
  public let toolName: String?
  public let toolCallId: String?
  public let toolPhase: String?
  public let toolArguments: String?
  public let toolEdit: ToolEdit?
  public let source: String?
  public let workflow: Workflow?
  public let agent: String?
  public let error: Bool?
  public let images: [ImageAttachment]?
  /// A command the owner ran from the composer, with what it printed.
  public let shell: ShellCommand?

  public struct ShellCommand: Codable, Sendable, Hashable {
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
    toolEdit = nil
    source = nil
    workflow = nil
    agent = nil
    self.error = error
    self.images = images
    shell = nil
  }

  public struct Workflow: Codable, Sendable, Hashable {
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
public struct LiveTool: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let arguments: String
  public let output: String
}

public struct PendingMessage: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let text: String
  public let mode: String

  /// Steers the turn under way, rather than waiting for it to end.
  public var steers: Bool { mode == "steer" }
}

public enum ThinkingLevel: String, Codable, Sendable, CaseIterable {
  case off, minimal, low, medium, high, xhigh, max

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .medium
  }
}

public struct ModelOption: Codable, Sendable, Hashable, Identifiable {
  public let provider: String
  public let id: String
  public let name: String
  public let contextWindow: Double?
  public let thinkingLevels: [ThinkingLevel]
  public let fast: Bool?

  public var reference: String { "\(provider)/\(id)" }

  /// A short name for tight places, like "Opus 5.5" for "Claude Opus 5.5".
  public var shortName: String {
    name.hasPrefix("Claude ") ? String(name.dropFirst("Claude ".count)) : name
  }
}

public struct AgentStatus: Codable, Sendable, Hashable {
  public struct Context: Codable, Sendable, Hashable {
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

  /// How full the context window is, from 0 to 1, when that's known.
  public var contextUsed: Double? {
    guard let tokens = context?.tokens, let window = context?.window, window > 0 else { return nil }

    return min(1, tokens / window)
  }
}

public struct ConversationTodo: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let subject: String
  public let status: String
  public let detail: String?

  public var done: Bool { status == "completed" }
  public var working: Bool { status == "in_progress" }
}

public struct StageAgent: Codable, Sendable, Hashable, Identifiable {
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

public struct Run: Codable, Sendable, Hashable, Identifiable {
  public let key: String
  public let title: String
  public let state: String
  public let waiting: String?
  public let stage: String?
  public let project: String?
  public let branch: String?
  public let instance: RunPeer?
  public let note: String?
  public let stopsAfter: String?

  public var id: String { key }
  /// Working, or waiting on something before it goes on.
  public var active: Bool { state == "working" || state == "waiting" }
}

public struct Split: Codable, Sendable, Hashable {
  public let mode: String
  public let runs: [Run]
}

public struct ResponseActivity: Codable, Sendable, Hashable {
  public let id: String
  public let since: String?
  public let retryAt: String?
}

/// A conversation as `GET /api/tickets/:key/events` streams it.
public struct ConversationSnapshot: Codable, Sendable, Hashable {
  public var responseActivity: ResponseActivity?
  public var agents: [StageAgent]?
  public var todos: [ConversationTodo]?
  public var split: Split?
  public var agent: AgentStatus
  public var ticket: Ticket
  public var messages: [Message]
  public var earlier: Bool?
  public var partial: String
  public var tools: [LiveTool]
  public var pending: [PendingMessage]

  /// Whether a reply is under way.
  public var responding: Bool { responseActivity != nil || !partial.isEmpty || !tools.isEmpty }
}

/// An account's usage with a model provider, as the status line reads it.
public struct ProviderUsage: Codable, Sendable, Hashable {
  public struct Account: Codable, Sendable, Hashable {
    public let label: String?
    public let status: String
    public let limits: [Limit]?
  }

  public struct Limit: Codable, Sendable, Hashable, Identifiable {
    public let label: String
    public let percentage: Double?
    public let resetLabel: String?

    public var id: String { label }
  }

  public let state: String
  public let providerId: String?
  public let account: Account?

  /// Whether Visor can read this provider's usage at all.
  public var available: Bool { state != "unavailable" }

  /// Whether the account answered with its limits.
  public var answered: Bool { account?.status == "success" }

  // A window for one model family, like "Fable Weekly limit", shows only in the details.
  private static func modelWindow(_ label: String) -> Bool {
    ["fable", "opus", "sonnet", "haiku"].contains { label.lowercased().hasPrefix($0 + " ") }
  }

  /// The windows the ring weighs, as the web's `usageMeters` picks them.
  public var meters: [Limit] {
    guard answered else { return [] }

    return (account?.limits ?? [])
      .filter { $0.percentage != nil && !Self.modelWindow($0.label) }
      .prefix(3)
      .map { $0 }
  }

  /// The fullest window, the one the ring shows, or extra usage for an account billed by it.
  public var primary: Limit? {
    if let extra = account?.limits?.first(where: { $0.label == "Extra usage" && $0.percentage != nil }) { return extra }

    return meters.max { ($0.percentage ?? 0) < ($1.percentage ?? 0) }
  }
}
