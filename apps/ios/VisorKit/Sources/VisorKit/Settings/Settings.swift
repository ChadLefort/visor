import Foundation

public struct SettingsSnapshot: Decodable, Sendable, Hashable {
  public let settings: [String: JSONValue]
  public let revision: Int
  public let restartRequired: Bool
}

public struct SettingsUpdate: Encodable, Sendable {
  public let settings: [String: JSONValue]
  public let revision: Int

  public init(settings: [String: JSONValue], revision: Int) {
    self.settings = settings
    self.revision = revision
  }
}

// oxlint-disable-next-line visor/comments -- the server's strict settings schema refuses a key it doesn't know
/// The phone saves the whole settings object back, so a key the server doesn't know fails every save.
public enum SettingKey: String, CaseIterable, Sendable {
  case provider, model, gitCommitModel, homeCards, homeUsage, workflow, workflows, workflowDefaultMode, jiraEnabled,
    jiraIntervalMs, jiraBoard, jiraBoards, jiraProjects, errorReports, showThinking, thinkingLevel, fastMode,
    promptCache, summarizeEarly, automaticRunsPaused, automaticSpendCap, botChatRetentionDays, projectChatRetentionDays,
    eventReminder, eventNotifications, todoNotifications, webSearchProvider, webFetchProvider, hiddenCalendars,
    newEventCalendar, disabledMcpServers, sidebarOrder, sidebarOff, orchestrator, chromeEndpoint, managedPortRange,
    disabledTools, disabledSkills, jiraWorkflows

  public var range: SettingRange? { Contract.shared.settings.ranges[rawValue] }

  public var longest: Int? {
    switch self {
    case .provider: Contract.shared.limits.modelProvider
    case .model: Contract.shared.limits.modelId
    default: nil
    }
  }
}

public struct SettingRange: Decodable, Sendable {
  let min: Double?
  let above: Double?
  let max: Double

  public func allows(_ value: Double) -> Bool {
    value <= max && value >= (min ?? -.infinity) && value > (above ?? -.infinity)
  }
}

struct SettingRules: Decodable, Sendable {
  let keys: [String]
  let ranges: [String: SettingRange]
}

extension VisorClient {
  public func settings() async throws -> SettingsSnapshot { try await get("/api/settings") }

  public func save(_ update: SettingsUpdate) async throws -> SettingsSnapshot {
    try await put("/api/settings", update)
  }
}

public enum PromptCache {
  public static var choices: [ContractChoice] { Contract.shared.promptCaches.choices }
  public static var standard: String { Contract.shared.promptCaches.default.id }
}
