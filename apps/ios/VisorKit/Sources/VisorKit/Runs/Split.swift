import Foundation

public struct SplitLine: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public var title: String
  public var brief: String
  public var project: String?
  public var chat: Bool?
  public var workflow: String?
  public var model: ChosenModel?
  public var instance: String?
  public var stopsAfter: String?

  public var runsAs: RunsAs {
    get { chat == true ? .chat : workflow.map(RunsAs.workflow) ?? .auto }
    set {
      chat = newValue == .chat ? true : nil
      workflow = if case .workflow(let id) = newValue { id } else { nil }
    }
  }

  public init(id: String, title: String, brief: String) {
    self.id = id
    self.title = title
    self.brief = brief
    project = nil
    chat = nil
    workflow = nil
    model = nil
    instance = nil
    stopsAfter = nil
  }

  public static var startingThinking: ThinkingLevel { Contract.shared.splitThinkingLevel }
  public static var limit: Int { Contract.shared.splitLineLimit }

  public var trimmed: SplitLine {
    var line = self

    line.title = title.trimmingCharacters(in: .whitespacesAndNewlines)
    line.brief = brief.trimmingCharacters(in: .whitespacesAndNewlines)

    return line
  }

  public var complete: Bool { !trimmed.title.isEmpty && !trimmed.brief.isEmpty }

  public static func newId(_ title: String, taken: Set<String>) -> String {
    let dashed = title.lowercased().replacing(/[^a-z0-9]+/, with: "-")
    let trimmed = dashed.drop { $0 == "-" }.reversed().drop { $0 == "-" }.reversed()
    let slug = String(String(trimmed).prefix(34).reversed().drop { $0 == "-" }.reversed())
    let base = slug.isEmpty ? "part" : slug
    var id = base
    var count = 2

    while taken.contains(id) {
      id = "\(base)-\(count)"
      count += 1
    }

    return id
  }
}

public struct SplitProposal: Decodable, Sendable, Hashable {
  public let lines: [SplitLine]
}

public struct SplitDraft: Sendable {
  private var edit: [SplitLine]?
  private var bases: [[SplitLine]] = []

  public init() {}

  public func lines(over proposed: [SplitLine]) -> [SplitLine] {
    guard let edit, bases.contains(proposed) else { return proposed }

    return edit
  }

  public mutating func change(to lines: [SplitLine], over proposed: [SplitLine]) {
    if !bases.contains(proposed) { bases = [proposed] }
    edit = lines
  }

  public mutating func sends(_ lines: [SplitLine], over proposed: [SplitLine]) {
    bases = Array(bases.drop { $0 != proposed }) + [lines.map(\.trimmed)]
  }
}

public struct RunWorkflows: Decodable, Sendable {
  public struct Workflow: Decodable, Sendable {
    public let id: String
    public let name: String
    public let stops: [TicketStage]
    public let defaultStop: String?
    let pullRequestStops: [String]?

    public func opensPullRequest(_ stop: String) -> Bool { pullRequestStops?.contains(stop) == true }
  }

  public let workflows: [Workflow]

  public static func load(_ client: VisorClient) async throws -> RunWorkflows {
    try await client.get("/api/runs/workflows")
  }

  public func workflow(_ id: String?) -> Workflow? { workflows.first { $0.id == id } ?? workflows.first }

  public func stops(of run: Run) -> RunStops? {
    guard run.instance == nil, let after = run.stoppedAt ?? run.stopsAfter, let workflow = workflow(run.workflow)
    else { return nil }

    return RunStops(workflow: workflow.name, after: workflow.stops.first { $0.id == after }?.name ?? after)
  }

  public func stopStages(_ workflow: String?) -> [TicketStage]? { self.workflow(workflow)?.stops }

  public var choices: [WorkflowName] { workflows.map { WorkflowName(id: $0.id, name: $0.name) } }

  public func name(of workflow: String) -> String? { choices.first { $0.id == workflow }?.name }
}

extension VisorClient {
  private struct SplitLines: Encodable {
    let lines: [SplitLine]
  }

  public func editSplit(_ key: String, lines: [SplitLine]) async throws {
    try await send(Self.conversationPath(key, "split"), SplitLines(lines: lines))
  }

  public func startSplit(_ key: String, lines: [SplitLine]) async throws {
    try await send(Self.conversationPath(key, "split/start"), SplitLines(lines: lines))
  }

  public func carryOn(_ run: String, of key: String, to stage: String) async throws {
    try await send(Self.conversationPath(key, "runs/\(Self.escape(run))/carry-on"), ["stage": stage])
  }
}
