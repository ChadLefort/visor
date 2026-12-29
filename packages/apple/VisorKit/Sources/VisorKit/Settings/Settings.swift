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
    jiraIntervalMs, jiraBoard, jiraBoards, jiraProjects, errorReports, releaseCheck, showThinking, thinkingLevel,
    fastMode,
    promptCache, summarizeEarly, automaticRunsPaused, automaticSpendCap, botChatRetentionDays, projectChatRetentionDays,
    screenshotRetentionDays,
    eventReminder, eventNotifications, todoNotifications, webSearchProvider, webFetchProvider, hiddenCalendars,
    calendarStyles, newEventCalendar, disabledMcpServers, sidebarOrder, sidebarOff, orchestrator, chromeEndpoint,
    managedPortRange, searchEngine, newTabSections, browserFavorites,
    disabledTools, disabledSkills, jiraWorkflows, editor, githubRepositories, host, port, origin, cloneFolder,
    skillsRoot, declinedSkills,
    instanceName, instanceColor, instanceIcon, vmsUseInstances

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
  let conflict: String
  let ranges: [String: SettingRange]
}

public enum PromptCache {
  public static var choices: [ContractChoice] { Contract.shared.promptCaches.choices }
  public static var standard: String { Contract.shared.promptCaches.default.id }
}

public enum GithubRepositoryFilter: String, Sendable, Hashable, Identifiable {
  case all, mine, organizations

  public var id: String { rawValue }

  public var settingValue: String? { self == .all ? nil : rawValue }

  public var label: String {
    switch self {
    case .all: "All"
    case .mine: "Only mine"
    case .organizations: "Only my organizations'"
    }
  }

  public static var choices: [GithubRepositoryFilter] {
    [.all] + Contract.shared.githubRepositories.compactMap(GithubRepositoryFilter.init(rawValue:))
  }

  public static func from(setting: String?) -> GithubRepositoryFilter {
    setting.flatMap(GithubRepositoryFilter.init(rawValue:)) ?? .all
  }
}
