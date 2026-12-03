import Foundation

public struct SplitLine: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public var title: String
  public var brief: String
  public var project: String?
  public var chat: Bool?
  public var workflow: String?
  public var model: ChosenModel?
  public let instance: String?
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

public struct RunWorkflows: Sendable {
  let settings: [String: JSONValue]

  public init(settings: [String: JSONValue]) { self.settings = settings }

  public static func load(_ client: VisorClient) async throws -> RunWorkflows {
    RunWorkflows(settings: try await client.settings().settings)
  }

  public func stopStages(_ workflow: String?) -> [TicketStage]? {
    stagesOf(workflow)?.compactMap { stage in
      guard stage["enabled"]?.bool == true, stage["lane"] == nil, let id = stage["id"]?.string else { return nil }

      return TicketStage(id: id, name: stage["name"]?.string ?? id)
    }
  }

  public func laterStages(_ workflow: String?, after stage: String) -> [TicketStage]? {
    guard let stages = stopStages(workflow) else { return nil }

    let at = stages.firstIndex { $0.id == stage }

    return Array(stages[(at.map { $0 + 1 } ?? 0)...])
  }

  public var choices: [WorkflowName] { WorkflowName.all(settings) }

  public func name(of workflow: String) -> String? { choices.first { $0.id == workflow }?.name }

  private func stagesOf(_ id: String?) -> [JSONValue]? {
    let base = settings["workflow"]?["stages"]?.array

    guard let id, id != Contract.shared.defaultWorkflow.id else { return base }

    return WorkflowName.named(settings).first { $0["id"]?.string == id }?["stages"]?.array ?? base
  }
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
