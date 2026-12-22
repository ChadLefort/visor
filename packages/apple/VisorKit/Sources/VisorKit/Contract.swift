import Foundation
import Synchronization

struct Contract: Decodable, Sendable {
  let tools: [String: ToolInfo]
  let mcpToolName: String
  let mcpStatuses: [String: String]
  let mcpConnectingPollMs: Int
  let mascot: [MascotLayer]
  let themes: [VisorTheme]
  let providerMarks: [ProviderMarkRule]
  let media: [String: [String]]
  let events: [String]
  let terminal: TerminalContract
  let needKinds: [String]
  let needMarks: [String]
  let needTones: [String: String]
  let calendarIcons: [String]
  let calendarSources: [CalendarSourceRule]
  let eventPrompt: EventPrompt
  let needActions: NeedActions
  let permission: PermissionWords
  let serverRanges: [String]
  let serverOverviewRanges: [String]
  let jiraKey: String
  let pullRequestUrl: String
  let branchName: String
  let jiraAttachment: String
  let imagePaths: ImagePaths
  let githubImages: [String: String]
  let jiraStages: JiraStages
  let jiraMapping: JiraMappingRules
  let assignedEmpty: JiraBoard.AssignedEmpty
  let limits: ServerLimits
  let heartbeat: HeartbeatLimits
  let levels: Levels
  let usagePoll: UsagePollRules
  let usageWindows: ProviderUsage.WindowRules
  let usageWords: UsageReadingWords
  let providerNames: [String: String]
  let usageHistory: UsageRange.Rules
  let visorService: String
  let visorTitle: String
  let siteTicketParam: String
  let siteOrigin: String
  let eventStream: EventStreamRules
  let queryRoots: QueryRoots
  let dashboardNotices: [StreamNotice]
  let controlledTabsNotice: String
  let queryTiming: QueryTimings
  let sessionCookieSuffix: String
  let trustDeviceCookieSuffix: String
  let twoFactorCookieSuffix: String
  let appUrlScheme: String
  let mobileSsoCallback: MobileSsoCallback
  let mobileLoopbackCallback: MobileLoopbackCallback
  let totpCodeLength: Int
  let backupCodeMinLength: Int
  let trustDeviceDays: Int
  let twoFactorMethods: [String]
  let oidcPresetIds: [String]
  let mobileSignInErrorCodes: MobileSignInErrorCodes
  let authEndpoints: AuthEndpoints
  let serverApiLevel: Int
  let loopbackHosts: [String]
  let modelLogin: ModelLoginRules
  let checkStates: [String: GithubCheckState.Words]
  let voiceMarker: String
  let dictation: DictationRules
  let speechWords: SpeechWords
  let rail: RailContract
  let keys: KeysContract
  let weatherWords: [String: String]
  let search: SearchRules
  let snooze: SnoozeRules
  let greetings: GreetingRules
  let placeholders: PlaceholderRules
  let homeCards: [String: HomeCard.Kind.Label]
  let home: HomeGrid.Rules
  let typing: TypingPace
  let look: MascotLook
  let mascotGlow: MascotGlowRules
  let intro: MascotIntro
  let loadingRing: LoadingRingRules
  let windowOpacity: WindowOpacity
  let sidebarLimits: SidebarLimits
  let desktopLayout: DesktopLayout
  let pullRefresh: PullRefreshRules
  let liveActivity: LiveActivityRules
  let badgeInk: BadgeInk
  let burdenTones: [String: String]
  let stageColors: [String: String]
  let runs: RunWords
  let serverStatuses: [String]
  let containerHealths: [String]
  let beszel: ServerText.Rules
  let vmNetworks: [String]
  let vmActions: [String]
  let workspaceRuntimes: [String]
  let ticketKinds: [String: TicketKindRules]
  let chatFilters: [ConversationFilters.Group]
  let workFilters: [ConversationFilters.Group]
  let sections: SectionIds
  let council: CouncilWords
  let definitions: DefinitionRules
  let memory: MemoryWords.Words
  let workflowModes: [String]
  let shippedWorkflows: [JSONValue]
  let crons: CronLimits
  let reminders: ReminderChoices
  let promptCaches: ContractChoices
  let defaultWorkflow: WorkflowName
  let thinkingLevels: [String]
  let splitThinkingLevel: ThinkingLevel
  let splitLineLimit: Int
  let cronThinkingLevel: ThinkingLevel
  let jiraInterval: JiraInterval
  let settings: SettingRules
  let webProviders: WebProviderRules
  let wireValues: [String: [String]]
  let slashCommands: [String: SlashCommandWords]
  let skillCommand: String
  let reviewerStates: [String]
  let pullReviews: [String: PullReview.Badge]
  let github: GithubContract
  let githubRepositories: [String]
  let jiraBoardTypes: [String: String]
  let shimmer: ThinkingLabel.Shimmer
  let thinkingFold: ThinkingFold.Rules
  let projects: ProjectRules
  let agentTones: AgentTones
  let stageAgentRoles: [String]
  let readable: ReadableRule
  let calendarColors: [String]
  let pickedCalendarColors: [String]
  let calendarIconWords: [String: [String]]
  let roseRedShare: Double
  let plannedKinds: [PlannedItem.Filter]
  let instanceIcons: [String]
  let instanceColors: [String]
  let cli: InstalledCli.Words
  let notifications: NotificationButtons
  let savedImage: String
  let imageRefs: ImageRefsHeader
  let artifacts: ArtifactWords
  let errorReportScrub: ReportScrubRules
  let errorReportingOffVariables: [String]
  let errorReportFacts: ErrorReportFacts
  let git: GitContract
  let pushEndpoints: PushEndpoints
  let vim: VimRules
  let hint: HintLook
  let presenceEveryMs: Int
  let backendRestart: BackendRestart.Rules
  let linking: Linking
  let searchEngines: SearchEngine.Choices
  let newTab: NewTab.Rules
  let browserPicks: BrowserPickRules
  let browserRelay: BrowserRelayRules
  let deviceInputBatch: Int
  let reviewStage: String
  let workflowLimits: WorkflowLimits
  let defaultWorkflowConfig: JSONValue
  let backupKeep: KeepBounds
  let backupRestartWaitMs: Int
  let runPollMs: RunPoll
  let keyRules: KeyRules
  let sidePanes: SidePaneWidths
  let paneLimits: PaneLimits
  let paneHost: PaneHostRules
  let localBackend: LocalBackendRules
  let stageCanvas: StageCanvasUnits
  let themeEditor: ThemeEditorRules
  let mcpTiers: [String: McpTierInfo]
  let editors: EditorRules
  let editorSettings: EditorSettingsRules
  let vimMappings: VimMappingRules
  let skillBlock: String
  let firstSentence: String
  let mentionRules: MentionRules
  let commentIds: CommentIdRules
  let frame: FrameRules
  let settingsSections: SettingsSections
  let setupSteps: [SetupStepWords]
  let setupTools: [String: SetupToolCopy]
  let macPermissions: [MacPermissionInfo]
  let ownerMessage: OwnerMessageWidth
  let earlierMessages: EarlierMessagesRules
  let memoryBudgets: MemoryBudgetRules

  // It ships inside the app, so one that doesn't read is a broken build, not something to carry on
  // without.
  static let shared: Contract = {
    do {
      guard let url = Bundle.module.url(forResource: "contract", withExtension: "json") else {
        throw CocoaError(.fileNoSuchFile)
      }

      return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    } catch {
      fatalError("contract.json didn't load: \(error)")
    }
  }()
}

// oxlint-disable-next-line visor/comments -- the first read of Contract.shared decodes all of contract.json, which blocks whoever reads it
/// Starts reading the contract on another thread, so the app's first read waits on less of it or none.
public enum ContractPreload {
  public static func start() {
    Task.detached(priority: .userInitiated) { _ = Contract.shared }
  }
}

public enum VisorSite {
  public static func page(_ path: String) -> URL? { URL(string: Contract.shared.siteOrigin + path) }
}

public enum BranchName {
  public static func accepts(_ text: String) -> Bool {
    Contract.regex(Contract.shared.branchName).map { text.wholeMatch(of: $0) != nil } ?? false
  }
}

extension Contract {
  private static let regexCache = Mutex<[String: Regex<AnyRegexOutput>?]>([:])

  /// A pattern from the contract read as the server's JavaScript reads it, with `\d` and `\w` ASCII only.
  static func regex(_ source: String) -> Regex<AnyRegexOutput>? {
    regexCache.withLock { cache in
      if let cached = cache[source] { return cached }

      let compiled = (try? Regex(source))?.asciiOnlyDigits().asciiOnlyWordCharacters()

      cache[source] = compiled

      return compiled
    }
  }
}

public struct ContractChoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let label: String
}

struct ContractChoices: Decodable, Sendable {
  let choices: [ContractChoice]
  let `default`: ContractChoice
}

struct PermissionWords: Decodable, Sendable {
  let allow: String
  let decline: String
}

struct ImageRefsHeader: Decodable, Sendable {
  let header: String
  let value: String

  var headers: [String: String] { [header: value] }
}

struct EventStreamRules: Decodable, Sendable {
  let staleMs: Int
  let backoffFirstMs: Int
  let backoffMaxMs: Int
}

struct UsagePollRules: Decodable, Sendable {
  let loadingMs: Int
}

struct JiraStages: Decodable, Sendable {
  let named: [String: String]
  let categories: [String: String]
}

struct MobileSsoCallback: Decodable, Sendable {
  let host: String
  let path: String
}

struct MobileLoopbackCallback: Decodable, Sendable {
  let hosts: [String]
  let path: String
  let param: String
  let minPort: Int
  let maxPort: Int
  let timeoutMs: Int
}

struct MobileSignInErrorCodes: Decodable, Sendable {
  let oidcUnavailable: String
  let passkeyUnavailable: String
  let providerUnavailable: String
  let invalidRequest: String
  let unauthorized: String
  let accessDenied: String
}

struct TerminalChatCommands: Decodable, Sendable {
  struct Thinking: Decodable, Sendable {
    let command: String
    let levels: [String]
  }

  let modelPicker: String
  let directModelSwitch: Bool
  let resumePicker: String
  let directResume: Bool
  let thinking: Thinking?
}

public struct PaneComposer: Decodable, Sendable {
  public let folder: String?
  public let skills: [TerminalMenuItem]
}

public struct TerminalMenuItem: Decodable, Sendable, Equatable {
  public let name: String
  public let description: String
  public let typed: String
  public let argument: String?
  public let showsInTerminal: Bool?
  public let searchOnly: Bool?
  public let thinking: Bool?
}

public struct TerminalChatLimits: Decodable, Sendable {
  public let `default`: Int
  public let step: Int
  public let min: Int
  public let streamMin: Int
  public let max: Int
  public let loadAheadScreens: Int

  public static var server: TerminalChatLimits { Contract.shared.terminal.chatLimits }
}

struct TerminalChatEventNames: Decodable, Sendable {
  let snapshot: String
}

struct TerminalContract: Decodable, Sendable {
  struct Limit: Decodable, Sendable {
    let min: Int
    let max: Int
  }

  let limits: [String: Limit]
  let rexActions: [String]
  let rexStatuses: [String]
  let rexShellPrograms: [String]
  let agentMarks: [AgentMark]
  let chatHarnesses: [String]
  let chatHarnessNames: [String]
  let chatCommands: [String: TerminalChatCommands]
  let chatDefaultCommands: TerminalChatCommands
  let chatMenus: [String: [TerminalMenuItem]]
  let chatCompactCommand: String
  let chatLimits: TerminalChatLimits
  let chatEvents: TerminalChatEventNames
  let chatAgentStates: [String]
  let chatInterrupts: [String]
  let chatKeys: [String]
  let chatStates: [String]
  let chatSubmitModes: [String]

  struct AgentMark: Decodable, Sendable {
    let command: String
    let mark: String
  }

  let fromPalette: [String: String]

  func chatCommands(for harness: String?) -> TerminalChatCommands {
    guard let harness, let found = chatCommands[harness] else { return chatDefaultCommands }

    return found
  }

  static func clamp(_ value: Int, _ key: String) -> Int {
    guard let limit = Contract.shared.terminal.limits[key] else { return value }

    return min(max(value, limit.min), limit.max)
  }
}

public struct TypingPace: Decodable, Sendable {
  let letterMs: Int
  let idleMs: Int
  let reach: Int

  public static var letter: Duration { .milliseconds(Contract.shared.typing.letterMs) }
  public static var idle: Duration { .milliseconds(Contract.shared.typing.idleMs) }
  public static var reach: Int { Contract.shared.typing.reach }

  /// Where the pupil looks to read a point `across` a line, from 0 at its start to 1 at its end, as the
  /// web's `readingColumn` does. Halves round up, as JavaScript's `Math.round` rounds them.
  public static func column(across: Double) -> Int {
    let reach = Double(Self.reach)

    return Int((-reach + 2 * reach * min(1, max(0, across)) + 0.5).rounded(.down))
  }
}

public struct MascotLook: Decodable, Sendable {
  let reach: Int

  public static var reach: Int { Contract.shared.look.reach }
}

public struct MascotGlowRules: Decodable, Sendable {
  public struct Halo: Decodable, Sendable {
    public let reach: Double
    public let dark: Double
    public let light: Double
  }

  let wide: Halo
  let tight: Halo

  public static var wide: Halo { Contract.shared.mascotGlow.wide }
  public static var tight: Halo { Contract.shared.mascotGlow.tight }
}

public struct MascotIntro: Decodable, Sendable {
  public struct Step: Decodable, Sendable {
    public let ms: Int
    public let lit: Bool
    public let eye: Int
  }

  let ms: Int
  let fadeMs: Int
  let steps: [Step]

  public static var steps: [Step] { Contract.shared.intro.steps }
  public static var length: Duration { .milliseconds(Contract.shared.intro.ms) }
  public static var fade: Double { Double(Contract.shared.intro.fadeMs) / 1000 }
}

public struct LoadingRingRules: Decodable, Sendable {
  public let arc: Double
  public let lineShare: Double
  public let minLine: Double
  public let trackOpacity: Double
  public let lensFrom: Double
  public let lensShare: Double
  public let rimShare: Double
  public let minRim: Double
  public let pupilShare: Double
  public let pupilReach: Double
  let turnMs: Double
  let orbitMs: Double
  let pulseMs: Double
  public let pulseOpacity: Double

  public var turn: Double { turnMs / 1000 }
  public var orbit: Double { orbitMs / 1000 }
  public var pulse: Double { pulseMs / 1000 }

  public static var shared: LoadingRingRules { Contract.shared.loadingRing }
}

public struct PullRefreshRules: Decodable, Sendable {
  public let size: Double
  public let appear: Double
  public let trigger: Double
  public let reach: Double
  public let stillTop: Double

  public static var shared: PullRefreshRules { Contract.shared.pullRefresh }
}

public struct MascotLayer: Decodable, Sendable {
  public let tone: String
  public let color: String?
  public let runs: [[Int]]

  public static var all: [MascotLayer] { Contract.shared.mascot }
}

public struct VisorTheme: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let scheme: String
  public let syntax: String?
  public let palette: [String: String]
  public let terminal: [String: String]?

  public var light: Bool { scheme == "light" }

  public static var builtIn: [VisorTheme] { Contract.shared.themes }

  public static var oneDark: VisorTheme {
    builtIn.first ?? VisorTheme(id: "one-dark", name: "One Dark", scheme: "dark", palette: [:])
  }

  public var terminalColors: [String: String] {
    let fromPalette = Contract.shared.terminal.fromPalette.compactMapValues { palette[$0] }

    return (Self.oneDark.terminal ?? [:]).merging(fromPalette) { $1 }.merging(terminal ?? [:]) { $1 }
  }

  var codeTokens: [String: String] {
    let known = Contract.shared.themeEditor.syntaxThemes

    return (known.first { $0.id == syntax } ?? known.first { $0.scheme == scheme })?.tokens ?? [:]
  }

  public init(
    id: String, name: String, scheme: String, syntax: String? = nil, palette: [String: String],
    terminal: [String: String]? = nil
  ) {
    self.id = id
    self.name = name
    self.scheme = scheme
    self.syntax = syntax
    self.palette = palette
    self.terminal = terminal
  }
}

public struct BadgeInk: Decodable, Sendable {
  let lightest: Double
  let dark: String
  let light: String

  public static func on(_ hex: String) -> String {
    let ink = Contract.shared.badgeInk

    return (RGB(hex: hex)?.luminance ?? 0) > ink.lightest ? ink.dark : ink.light
  }
}

public enum PaletteKeys {
  public static func stage(_ stage: String) -> String { Contract.shared.stageColors[stage] ?? "dim" }

  public static func burden(_ label: String) -> String? { Contract.shared.burdenTones[label] }
}

public struct AttachmentLimits: Decodable, Sendable {
  public let images: Int
  /// A picture's most base64 characters.
  public let imageLength: Int
  public let imageSide: Int
  public let files: Int

  public static var server: AttachmentLimits { Contract.shared.limits.attachments }
}

public struct ServerLimits: Decodable, Sendable {
  public let todoTitle: Int
  public let todoNotes: Int
  /// A web link's most characters, counted in UTF-16 as JavaScript counts them.
  public let webLink: Int
  public let links: Int
  public let ticketSummary: Int
  public let homeAssistantToken: Int
  let highlight: Int
  let githubImage: Int
  public let commitMessage: Int
  let modelProvider: Int
  let modelId: Int
  let calendarRangeDays: Int
  let quote: Int
  public let message: Int
  public let fileMentions: Int
  let archivedKeys: Int
  let attachments: AttachmentLimits

  public static var server: ServerLimits { Contract.shared.limits }
}

struct CommentIdRules: Decodable, Sendable {
  let line: String
  let hints: [String]
}

extension DeviceInput {
  public static var batch: Int { Contract.shared.deviceInputBatch }
}

struct WorkflowLimits: Decodable, Sendable {
  let stages: Int
  let instructions: Int
}

extension WorkflowDraft {
  public static var stageLimit: Int { Contract.shared.workflowLimits.stages }
  public static var instructionsLimit: Int { Contract.shared.workflowLimits.instructions }
  public static var shippedDefault: WorkflowConfig? {
    try? Contract.shared.defaultWorkflowConfig.decode(WorkflowConfig.self)
  }
}

struct KeepBounds: Decodable, Sendable {
  let min: Int
  let max: Int
}

extension BackupsSnapshot {
  public static var keepRange: ClosedRange<Int> { Contract.shared.backupKeep.min...Contract.shared.backupKeep.max }

  public static var restartWait: Duration { .milliseconds(Contract.shared.backupRestartWaitMs) }
}

public struct RunPoll: Decodable, Sendable {
  let running: Int

  public static var running: Duration { .milliseconds(Contract.shared.runPollMs.running) }
}

public struct SidePaneWidths: Decodable, Sendable {
  public let min: Double
  public let deviceWidth: Double

  public static var shared: SidePaneWidths { Contract.shared.sidePanes }
}

public struct StageCanvasUnits: Decodable, Sendable {
  public let slot: Double
  public let laneDrop: Double
  public let laneGutter: Double

  public static var shared: StageCanvasUnits { Contract.shared.stageCanvas }
}

public struct ThemeEditorRules: Decodable, Sendable {
  public struct PaletteLabel: Decodable, Sendable, Hashable, Identifiable {
    public let key: String
    public let label: String

    public var id: String { key }
  }

  public struct SyntaxTheme: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let scheme: String
    let tokens: [String: String]
  }

  public let paletteLabels: [PaletteLabel]
  public let syntaxThemes: [SyntaxTheme]
  public let maxName: Int
  public let maxThemes: Int

  public static var server: ThemeEditorRules { Contract.shared.themeEditor }
}

struct McpTierInfo: Decodable, Sendable {
  let label: String
  let description: String
}

extension McpClient.Tier {
  public var title: String { Contract.shared.mcpTiers[rawValue]?.label ?? rawValue }
  public var summary: String { Contract.shared.mcpTiers[rawValue]?.description ?? "" }
}

struct EditorRules: Decodable, Sendable {
  struct SSHHost: Decodable, Sendable {
    let max: Int
    let pattern: String
  }

  let choices: [EditorChoice]
  let sshHost: SSHHost
  let targetPath: String
  let launchTimeoutMs: Int
}

public struct EditorChoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let description: String?
  public let remoteOverSsh: Bool
  public let remoteNeeds: String?

  public static var all: [EditorChoice] { Contract.shared.editors.choices }

  public static var targetPath: String { Contract.shared.editors.targetPath }

  public static var launchTimeout: TimeInterval { Double(Contract.shared.editors.launchTimeoutMs) / 1000 }

  public static func acceptsSSHHost(_ host: String) -> Bool {
    let rule = Contract.shared.editors.sshHost

    return host.utf16.count <= rule.max
      && (Contract.regex(rule.pattern).map { host.wholeMatch(of: $0) != nil } ?? false)
  }
}

extension ServerText {
  public static var poll: Duration { .milliseconds(Contract.shared.beszel.pollMs) }
}

public struct OwnerMessageWidth: Decodable, Sendable {
  public let share: Double
  public let widest: Double

  public static var shared: OwnerMessageWidth { Contract.shared.ownerMessage }

  public func width(in row: Double) -> Double { min(row * share, widest) }
}

public struct EarlierMessagesRules: Decodable, Sendable {
  public let maxPages: Int
  public let nearScreens: Double
  public let nearPixels: Double

  public static var shared: EarlierMessagesRules { Contract.shared.earlierMessages }

  public func prefetchReach(in viewportHeight: Double) -> Double {
    max(viewportHeight * nearScreens, nearPixels)
  }
}
