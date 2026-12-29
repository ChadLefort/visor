import Foundation

public enum MessageRole: String, OpenEnum, Sendable, CaseIterable {
  case user, assistant, tool, system

  public init(unknown: String) { self = .system }
}

public struct ImageAttachment: Codable, Sendable, Hashable {
  public let mimeType: String
  public let data: String?
  // oxlint-disable-next-line visor/comments
  /// A same-origin path the server serves the picture's bytes at, for a picture it sent by reference.
  public let url: String?
  // oxlint-disable-next-line visor/comments -- read from the picture's own header
  /// In pixels; nil when its header can't be read.
  public let pixelSize: CGSize?
  private let digest: Int

  enum CodingKeys: String, CodingKey { case mimeType, data, url, width, height }

  public init(mimeType: String, data: String) {
    var hasher = Hasher()

    hasher.combine(data)
    self.mimeType = mimeType
    self.data = data
    url = nil
    pixelSize = Self.pixelSize(base64: data)
    digest = hasher.finalize()
  }

  init(mimeType: String, url: String, pixelSize: CGSize?) {
    var hasher = Hasher()

    hasher.combine(url)
    self.mimeType = mimeType
    data = nil
    self.url = url
    self.pixelSize = pixelSize
    digest = hasher.finalize()
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let mimeType = try container.decode(String.self, forKey: .mimeType)

    guard let url = try container.decodeIfPresent(String.self, forKey: .url) else {
      self.init(mimeType: mimeType, data: try container.decode(String.self, forKey: .data))

      return
    }

    let width = (try? container.decodeIfPresent(Double.self, forKey: .width)) ?? 0
    let height = (try? container.decodeIfPresent(Double.self, forKey: .height)) ?? 0

    self.init(
      mimeType: mimeType, url: url,
      pixelSize: width > 0 && height > 0 ? CGSize(width: width, height: height) : nil)
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encode(mimeType, forKey: .mimeType)
    try container.encodeIfPresent(data, forKey: .data)

    guard let url else { return }

    try container.encode(url, forKey: .url)
    try container.encodeIfPresent(pixelSize?.width, forKey: .width)
    try container.encodeIfPresent(pixelSize?.height, forKey: .height)
  }

  public static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.digest == rhs.digest && lhs.data?.utf8.count == rhs.data?.utf8.count && lhs.url == rhs.url
      && lhs.mimeType == rhs.mimeType
  }

  public func hash(into hasher: inout Hasher) { hasher.combine(digest) }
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
  public let artifacts: [ClaudeArtifact]?
  public let shell: ShellCommand?
  public let thinking: String?
  public let council: CouncilReportNote?
  public let run: Ticket.RunRow?
  public let reportOnly: Bool?
  let sendOutcome: SendOutcome?

  struct SendOutcome: Decodable, Sendable, Hashable { let ids: [String] }

  public struct ShellCommand: Decodable, Sendable, Hashable {
    public let requestId: String?
    public let shared: Bool?
    public let command: String
    public var output: String
    public let truncated: Bool?
    public let status: String
    public let exitCode: Int?
    public let durationMs: Double?

    public var running: Bool { status == "running" }
  }

  public init(
    id: String, role: MessageRole, text: String, toolName: String? = nil, toolCallId: String? = nil,
    toolPhase: String? = nil, toolArguments: String? = nil, error: Bool? = nil, images: [ImageAttachment]? = nil,
    artifacts: [ClaudeArtifact]? = nil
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
    self.artifacts = artifacts
    shell = nil
    thinking = nil
    council = nil
    run = nil
    reportOnly = nil
    sendOutcome = nil
  }

  public struct Workflow: Decodable, Sendable, Hashable {
    public struct Ticket: Decodable, Sendable, Hashable {
      public let key: String
      public let summary: String
    }

    public let stage: String
    public let ticket: Ticket?
  }

  public var failed: Bool { error == true }

  func with(text: String) -> Message {
    var message = self

    message.text = text

    return message
  }

  public var workflowStage: String? { workflow?.stage }

  public var isInstructions: Bool { source == "workflow" }

  public var isReport: Bool { source == "agent" }

  public var isToolCall: Bool { toolPhase == "call" }

  public var stageReport: StageReport? {
    guard toolName == "stage", let fields = JSONValue.parse(toolArguments ?? ""), fields["action"]?.string == "finish"
    else {
      return nil
    }

    return StageReport(
      stage: fields["stage"]?.string, outcome: fields["outcome"]?.string ?? "", summary: fields["summary"]?.string)
  }
}

public struct StageReport: Sendable, Hashable {
  public let stage: String?
  public let outcome: String
  public let summary: String?

  public var blocked: Bool { outcome == "blocked" }
}

public struct LiveTool: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let arguments: String
  public var output: String
}

public struct PermissionRequest: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let options: [AgentChoice]
}

extension PermissionRequest {
  public static var allow: String { Contract.shared.permission.allow }
  public static var decline: String { Contract.shared.permission.decline }
}

public struct AgentChoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let label: String
}

public struct PendingMessage: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let text: String
  public let mode: String

  public var steers: Bool { mode == "steer" }
  public var content: MessagePick.Split { MessagePick.split(text: text, images: []) }
}

// oxlint-disable-next-line visor/comments -- newer servers can send unknown levels
/// A level a newer server names keeps its name, so choosing another model or fast mode sends it back unchanged.
public enum ThinkingLevel: OpenEnum, Encodable, Sendable, Hashable {
  case off, minimal, low, medium, high, xhigh, max
  case other(String)

  public init?(rawValue: String) {
    switch rawValue {
    case "off": self = .off
    case "minimal": self = .minimal
    case "low": self = .low
    case "medium": self = .medium
    case "high": self = .high
    case "xhigh": self = .xhigh
    case "max": self = .max
    default: return nil
    }
  }

  public init(unknown: String) { self = .other(unknown) }

  public var rawValue: String {
    switch self {
    case .off: "off"
    case .minimal: "minimal"
    case .low: "low"
    case .medium: "medium"
    case .high: "high"
    case .xhigh: "xhigh"
    case .max: "max"
    case .other(let raw): raw
    }
  }
}

public struct ModelOption: Decodable, Sendable, Hashable, Identifiable {
  public let provider: String
  public let id: String
  public let name: String
  public let contextWindow: Double?
  public let thinkingLevels: [ThinkingLevel]
  public let fast: Bool?
  let notInVm: Bool?

  public var reference: String { "\(provider)/\(id)" }

  public var shortName: String {
    name.hasPrefix("Claude ") ? String(name.dropFirst("Claude ".count)) : name
  }

  public var supportsReasoning: Bool { thinkingLevels.contains { $0 != .off } }

  public var contextWindowLabel: String? {
    contextWindow.flatMap { $0 > 0 ? UsageLabels.tokens($0) : nil }
  }
}

public struct AgentStatus: Decodable, Sendable, Hashable {
  public struct Context: Decodable, Sendable, Hashable {
    public let tokens: Double?
    public let window: Double?
    public let estimated: Bool?
    public let reason: String?

    public var percent: Double? {
      guard let tokens, let window, window > 0 else { return nil }

      return max(0, min(100, tokens / window * 100))
    }
  }

  public let model: ModelOption
  public let thinkingLevel: ThinkingLevel
  public let fast: Bool
  public let context: Context?
  public let providerUsage: ProviderUsage?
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
  public let stage: String?
  public let role: String
  public let assignment: String
  public let agentName: String?
  public let color: String?
  public let icon: String?
  public let model: String?
  public let thinking: String?
  public let status: String
  public let statusLabel: String
  public let summary: String?
  public let background: Bool?
  public let council: String?
  public let todo: String?

  public var name: String { agentName.map { $0.prefix(1).uppercased() + $0.dropFirst() } ?? role.capitalized }
  public var running: Bool { status == "running" }
  public var blocked: Bool { status == "blocked" }
  public var tone: String { Self.tone(color) }

  public static func tone(_ color: String?) -> String {
    let tones = Contract.shared.agentTones

    return color.flatMap { tones.colors[$0] } ?? tones.fallback
  }

  public static func symbol(role: String) -> String? {
    switch role {
    case "reviewer": "magnifyingglass"
    case "implementer": "hammer"
    case "investigator": "safari"
    default: nil
    }
  }
}

struct AgentTones: Decodable, Sendable {
  let colors: [String: String]
  let fallback: String
}

public struct AgentTranscript: Decodable, Sendable, Hashable {
  public let agent: StageAgent
  public let messages: [Message]
  public let partial: String
  public let tools: [LiveTool]
}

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

  public var status: TicketStatus {
    switch self {
    case .working: .running
    case .waiting: .waiting
    case .handedBack: .completed
    case .stopped, .moved, .other: .stopped
    case .failed: .blocked
    }
  }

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
  public let line: String?
  public let title: String
  public let state: RunState
  public let waiting: String?
  public let stage: String?
  public let project: String?
  public let branch: String?
  public let instance: RunPeer?
  public let note: String?
  public let movedTo: RunPeer?
  public let stopsAfter: String?
  public let workflow: String?
  public let stoppedAt: String?
  public let carryOn: [TicketStage]?

  public var id: String { key }
  public var active: Bool { state == .working || state == .waiting }

  public var stateLabel: String {
    let runs = Contract.shared.runs

    if state == .waiting, let words = waiting.flatMap({ runs.waiting[$0] }) {
      return words.prefix(1).uppercased() + words.dropFirst()
    }

    return runs.labels[state.rawValue] ?? state.rawValue.capitalized
  }

  public var status: TicketStatus { state.status }

  public var statusLabel: String { movedTo.map { "Moved to \($0.name)" } ?? stateLabel }

  public func detail(project: String?, place: String?, stops: RunStops?) -> String {
    let stopped = stops != nil && state == .handedBack && stoppedAt != nil

    return [
      stops?.workflow, stopped ? nil : stage, project, place,
      stops.map { "\(stopped ? "stopped" : "stops") after \($0.after)" }, stopped ? nil : stateWords,
    ]
    .compactMap { $0 }
    .joined(separator: " · ")
  }

  private var stateWords: String? {
    switch state {
    case .working: nil
    case .waiting: Contract.shared.runs.waiting[waiting ?? "question"]
    default: statusLabel
    }
  }

  public static func count(_ runs: [Run]) -> String {
    let waiting = runs.count { $0.state == .waiting }

    return waiting == 0 ? "\(runs.count)" : "\(runs.count) · \(waiting) \(waiting == 1 ? "needs" : "need") you"
  }
}

public struct RunStops: Decodable, Sendable, Hashable {
  let workflow: String
  let after: String
}

struct RunWords: Decodable, Sendable {
  let labels: [String: String]
  let waiting: [String: String]
  let unasked: InstanceVerdict
  let here: String
  let addRun: String
}

public struct Split: Decodable, Sendable, Hashable {
  public let mode: String
  public let proposal: SplitProposal?
  public let runs: [Run]
  let combinable: [String]?

  public var chat: Bool { mode == "chat" }

  public var combinableRuns: [Run] { runs.filter { combinable?.contains($0.key) == true } }

  public var heading: String {
    if chat { return "Start runs from this chat" }

    return runs.isEmpty ? "Split into separate conversations" : "More runs for this split"
  }

  public func startLabel(_ count: Int) -> String {
    if chat { return count == 1 ? "Start 1 run" : "Start \(count) runs" }

    if !runs.isEmpty { return "Start \(count) more" }

    return count == 1 ? "Start 1 conversation" : "Start \(count) conversations"
  }
}

public struct ResponseActivity: Decodable, Sendable, Hashable {
  public let id: String
  public let since: String?
  public let retryAt: String?

  public init(id: String, since: String?) {
    self.id = id
    self.since = since
    retryAt = nil
  }
}

public struct ConversationSnapshot: Decodable, Sendable, Hashable {
  public var responseActivity: ResponseActivity?
  public var agents: [StageAgent]?
  public var todos: [ConversationTodo]?
  public var artifacts: [ArtifactSummary]?
  public var claudeArtifacts: [ClaudeArtifact]?
  public var handOffs: [HandOff]?
  public var split: Split?
  public var council: Council?
  public var agent: AgentStatus
  public var ticket: Ticket
  public var messages: [Message]
  public var before: String?
  public var partial: String
  public var partialThinking: String?
  public var tools: [LiveTool]
  /// What each running command has printed, by its message, which stays as it started until the command ends.
  public var shells: [String: Message.ShellCommand]?
  public var permission: PermissionRequest?
  public var pending: [PendingMessage]
  public var usage: SessionUsage?

  public var responding: Bool { responseActivity != nil || !partial.isEmpty || !tools.isEmpty }

  public var helpers: [StageAgent] { (agents ?? []).filter { $0.council == nil } }

  public var latestClaudeArtifacts: [String: ClaudeArtifact] {
    Dictionary((claudeArtifacts ?? []).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
  }
}

public struct ProviderUsage: Decodable, Sendable, Hashable {
  public struct Account: Decodable, Sendable, Hashable {
    public let label: String?
    public let status: String
    public let errorCode: ErrorCode?
    public let errorReason: ErrorReason?
    public let accountName: String?
    public let observedAt: String?
    public let stale: Bool?
    public let limits: [Limit]?
    public let readings: [Reading]?
    public let banked: Banked?

    public var needsSignIn: Bool { errorCode == .signInRequired }
  }

  public enum ErrorCode: OpenEnum, Sendable, Hashable, CaseIterable {
    case usageUnavailable, signInRequired
    case unknown(String)

    public static let allCases: [ErrorCode] = [.usageUnavailable, .signInRequired]

    public init?(rawValue: String) {
      switch rawValue {
      case "USAGE_UNAVAILABLE": self = .usageUnavailable
      case "SIGN_IN_REQUIRED": self = .signInRequired
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .usageUnavailable: "USAGE_UNAVAILABLE"
      case .signInRequired: "SIGN_IN_REQUIRED"
      case .unknown(let raw): raw
      }
    }
  }

  public enum ErrorReason: OpenEnum, Sendable, Hashable, CaseIterable {
    case network, timeout, rateLimited, providerError, needsCli
    case unknown(String)

    public static let allCases: [ErrorReason] = [.network, .timeout, .rateLimited, .providerError, .needsCli]

    public init?(rawValue: String) {
      switch rawValue {
      case "network": self = .network
      case "timeout": self = .timeout
      case "rate-limited": self = .rateLimited
      case "provider-error": self = .providerError
      case "needs-cli": self = .needsCli
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .network: "network"
      case .timeout: "timeout"
      case .rateLimited: "rate-limited"
      case .providerError: "provider-error"
      case .needsCli: "needs-cli"
      case .unknown(let raw): raw
      }
    }
  }

  public struct Limit: Decodable, Sendable, Hashable, Identifiable {
    public let label: String
    public let kind: String?
    public let windowMinutes: Int?
    public let percentage: Double?
    public let resetAt: String?
    public let resetText: String?
    public let amountLabel: String?

    public var id: String { label }
  }

  public struct Banked: Decodable, Sendable, Hashable {
    public let count: Int
    public let expiresLabel: String?
  }

  public struct Reading: Decodable, Sendable, Hashable {
    public let label: String
    public let valueLabel: String
  }

  public struct Meter: Decodable, Sendable, Hashable {
    public let label: String
    public let kind: String?
    public let windowMinutes: Int?
    public let percentage: Double
  }

  public let state: String
  public let reason: String?
  public let cliPath: String?
  public let providerId: String?
  public let account: Account?
  public let observedAt: String?
  public let stale: Bool?
  /// None from a Visor too old to say.
  public let primary: Meter?
  public let meters: [Meter]?

  public var available: Bool { state != "unavailable" }

  public var answered: Bool { account?.status == "success" }

  // oxlint-disable-next-line visor/comments -- server loading state semantics
  /// A read the server started and hasn't finished, so asking again soon brings its answer.
  public var loading: Bool { state == "loading" }

  public static var loadingPoll: Duration { .milliseconds(Contract.shared.usagePoll.loadingMs) }
}
