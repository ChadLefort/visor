import Foundation

public struct WorkflowStage: Codable, Sendable, Hashable, Identifiable {
  public struct Place: Codable, Sendable, Hashable {
    public var x: Int
    public var y: Int

    public init(x: Int, y: Int) {
      self.x = x
      self.y = y
    }
  }

  public enum Kind: String, Codable, Sendable, CaseIterable {
    case split, runs

    public var title: String { self == .split ? "Waits for Start" : "Starts runs" }
  }

  public var id: String
  public var name: String
  public var instructions: String
  public var commands: [String]
  public var enabled: Bool
  public var readOnly: Bool
  public var skippable: Bool
  public var requiresPullRequest: Bool
  public var requiresApproval: Bool?
  public var movesJira: Bool
  public var returnsTo: [String]
  public var position: Place?
  public var kind: Kind?
  public var lane: String?
  public var handsBackAfter: String?
  public var council: String?

  public init(id: String, name: String) {
    self.id = id
    self.name = name
    instructions = ""
    commands = []
    enabled = true
    readOnly = false
    skippable = false
    requiresPullRequest = false
    movesJira = false
    returnsTo = []
  }

  public var label: String {
    let trimmed = name.trimmingCharacters(in: .whitespaces)

    return trimmed.isEmpty
      ? id.prefix(1).uppercased() + id.dropFirst().replacingOccurrences(of: "-", with: " ") : trimmed
  }

  public var inSplitLane: Bool { lane != nil }

  public var checks: [String] {
    commands.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  }

  public var tags: [String] {
    let count = checks.count

    return [
      kind?.title, enabled ? nil : "Off", readOnly ? "Read-only" : nil, skippable ? "Can skip" : nil,
      requiresApproval == true ? "Approval" : nil, requiresPullRequest ? "Needs PR" : nil, movesJira ? "Jira" : nil,
      council == nil ? nil : "Council", count == 0 ? nil : count == 1 ? "1 check" : "\(count) checks",
    ]
    .compactMap(\.self)
  }
}

public struct NamedWorkflow: Codable, Sendable, Hashable, Identifiable {
  public var id: String
  public var name: String
  public var stages: [WorkflowStage]
}

public struct WorkflowConfig: Codable, Sendable, Hashable {
  public struct Jira: Codable, Sendable, Hashable { public var moveTo: [String] }
  public struct PullRequests: Codable, Sendable, Hashable { public var draft: Bool }

  public var stages: [WorkflowStage]
  public var jira: Jira
  public var pullRequests: PullRequests
}

public struct WorkflowDraft: Sendable, Hashable {
  public static let defaultId = Contract.shared.defaultWorkflow.id
  public static let defaultName = Contract.shared.defaultWorkflow.name

  public var config: WorkflowConfig
  public var named: [NamedWorkflow]
  let keepsNamed: Bool

  public init?(_ settings: [String: JSONValue]) {
    guard let config = try? settings[SettingKey.workflow.rawValue]?.decode(WorkflowConfig.self) else { return nil }

    self.config = config
    keepsNamed = settings[SettingKey.workflows.rawValue] != nil
    named = WorkflowName.named(settings).compactMap { try? $0.decode(NamedWorkflow.self) }
  }

  public static var shipped: [NamedWorkflow] {
    Contract.shared.shippedWorkflows.compactMap { try? $0.decode(NamedWorkflow.self) }
  }

  public var choices: [WorkflowName] {
    [Contract.shared.defaultWorkflow] + named.map { WorkflowName(id: $0.id, name: $0.name) }
  }

  public func stages(_ workflow: String) -> [WorkflowStage] {
    named.first { $0.id == workflow }?.stages ?? config.stages
  }

  public mutating func setStages(_ stages: [WorkflowStage], of workflow: String) {
    if let at = named.firstIndex(where: { $0.id == workflow }) {
      named[at].stages = stages
    } else {
      config.stages = stages
    }
  }

  public func saving(into settings: [String: JSONValue], from saved: WorkflowDraft) -> [String: JSONValue] {
    var next = settings

    next[SettingKey.workflow.rawValue] = Self.value(cleaned(config))

    if keepsNamed || named != saved.named {
      next[SettingKey.workflows.rawValue] = Self.value(
        named.map { workflow in
          var workflow = workflow

          workflow.stages = workflow.stages.map(Self.cleaned)

          return workflow
        })
    }

    let removed = Set(saved.named.map(\.id)).subtracting(named.map(\.id))

    if !removed.isEmpty, let keys = settings[SettingKey.jiraWorkflows.rawValue]?.object {
      let kept = keys.filter { _, id in !removed.contains(id.string ?? "") }

      next[SettingKey.jiraWorkflows.rawValue] = kept.isEmpty ? nil : .object(kept)
    }

    return next
  }

  public func file(_ workflow: String) -> Data {
    var shown = cleaned(config)

    shown.stages = stages(workflow).map(Self.cleaned)

    let encoder = JSONEncoder()

    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]

    return (try? encoder.encode(shown)) ?? Data()
  }

  public mutating func fill(_ workflow: String, from data: Data) throws {
    let read: WorkflowConfig

    do {
      read = try JSONDecoder().decode(WorkflowConfig.self, from: data)
    } catch {
      throw WorkflowFileError()
    }

    if workflow == Self.defaultId {
      config = read
    } else {
      setStages(read.stages, of: workflow)
    }
  }

  private func cleaned(_ config: WorkflowConfig) -> WorkflowConfig {
    var config = config

    config.stages = config.stages.map(Self.cleaned)

    return config
  }

  private static func cleaned(_ stage: WorkflowStage) -> WorkflowStage {
    var stage = stage

    stage.commands = stage.checks

    return stage
  }

  static func value(_ encodable: some Encodable) -> JSONValue? {
    (try? JSONEncoder().encode(encodable)).flatMap(JSONValue.parse)
  }
}

public struct WorkflowFileError: LocalizedError {
  public var errorDescription: String? {
    "That file isn't a Visor workflow. Pick a workflow file, like the one Export makes."
  }
}

public struct CouncilFile: Decodable, Sendable, Hashable, Identifiable {
  public struct Lineup: Decodable, Sendable, Hashable { public let mode: String }

  public let name: String
  public let lineup: Lineup?

  public var id: String { name }

  public var title: String {
    guard let lineup else { return "\(name) (can’t run)" }

    return "\(name) (\(lineup.mode == "review" ? "reviews" : "makes changes"))"
  }
}

extension VisorClient {
  public func allCouncils() async throws -> [CouncilFile] {
    struct Answer: Decodable { let councils: [CouncilFile] }

    let answer: Answer = try await get(Self.path("/api/councils", ["all": "true"]))

    return answer.councils
  }

  public func save(_ settings: [String: JSONValue], at revision: Int) async throws -> SettingsSnapshot {
    try await save(SettingsUpdate(settings: settings, revision: revision))
  }
}
