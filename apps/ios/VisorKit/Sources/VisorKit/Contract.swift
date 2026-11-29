import Foundation

/// What the app shares with the web app, from `contract.json`, which `tooling/ios-contract.ts`
/// writes: the tool catalog, the mascot mark, the themes, the provider marks, the file types each
/// viewer takes, and the limits and patterns the server checks that the app mirrors.
struct Contract: Decodable, Sendable {
  let tools: [String: ToolInfo]
  let renamed: [String: String]
  let mascot: [MascotLayer]
  let themes: [VisorTheme]
  let providerMarks: [ProviderMarkRule]
  let media: [String: [String]]
  let events: [String]
  let terminal: TerminalContract
  let needKinds: [String]
  let needActions: NeedActions
  let permission: PermissionWords
  let serverRanges: [String]
  let jiraKey: String
  let pullRequestUrl: String
  let jiraAttachment: String
  let githubImages: [String: String]
  let jiraStages: JiraStages
  let limits: ServerLimits
  let heartbeat: HeartbeatLimits
  let levels: Levels
  let visorService: String
  let visorTitle: String
  let siteTicketParam: String
  let siteOrigin: String
  let eventStream: EventStreamRules
  let sessionCookieSuffix: String
  let trustDeviceCookieSuffix: String
  let twoFactorCookieSuffix: String
  let appUrlScheme: String
  let mobileSsoCallback: MobileSsoCallback
  let totpCodeLength: Int
  let backupCodeMinLength: Int
  let trustDeviceDays: Int
  let twoFactorMethods: [String]
  let oidcPresetIds: [String]
  let mobileOidcErrorCodes: MobileOidcErrorCodes
  let authEndpoints: AuthEndpoints
  /// The `SERVER_API_LEVEL` this app was built against, the oldest server it reads.
  let serverApiLevel: Int
  let loopbackHosts: [String]
  let checkStates: [String: GithubCheckState.Words]
  let voiceMarker: String
  let rail: RailContract
  let weatherWords: [String: String]
  let search: SearchRules
  let snooze: SnoozeRules
  let greetings: GreetingRules
  let typing: TypingPace
  let look: MascotLook
  let intro: MascotIntro
  let liveActivity: LiveActivityRules
  let badgeInk: BadgeInk
  let burdenTones: [String: String]
  let stageColors: [String: String]
  let runs: RunWords
  let serverStatuses: [String]
  let workspaceRuntimes: [String]
  let workflowModes: [String]
  let jiraInterval: JiraInterval
  let slashCommands: [String: SlashCommandWords]
  let reviewerStates: [String]
  let pullReviews: [String: PullReview.Badge]
  let shimmer: ThinkingLabel.Shimmer
  let thinkingFold: ThinkingFold.Rules
  let instanceIcons: [String]
  let notifications: NotificationButtons
  let savedImage: String
  let errorReportScrub: ReportScrubRules
  let errorReportingOffVariables: [String]
  let errorReportFacts: ErrorReportFacts
  let git: GitContract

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

/// Visor's public site (`SITE_ORIGIN`), for pages the app links out to.
public enum VisorSite {
  public static func page(_ path: String) -> URL? { URL(string: Contract.shared.siteOrigin + path) }
}

extension Contract {
  /// A pattern from the contract read as the server's JavaScript reads it, with `\d` and `\w` ASCII only.
  static func regex(_ source: String) -> Regex<AnyRegexOutput>? {
    (try? Regex(source))?.asciiOnlyDigits().asciiOnlyWordCharacters()
  }
}

/// The words of the answers every chat's agent question has beside the ones the agent offers.
struct PermissionWords: Decodable, Sendable {
  let decline: String
}

/// Timings shared with the web app's SSE client (`packages/shared/src/transport.ts`).
struct EventStreamRules: Decodable, Sendable {
  let staleMs: Int
  let backoffFirstMs: Int
  let backoffMaxMs: Int
}

/// The stages Jira's common status names and its status categories stand for, as the web guesses them.
struct JiraStages: Decodable, Sendable {
  let named: [String: String]
  let categories: [String: String]
}

/// The universal link an identity provider flow ends on (`MOBILE_SSO_CALLBACK`).
struct MobileSsoCallback: Decodable, Sendable {
  let host: String
  let path: String
}

struct MobileOidcErrorCodes: Decodable, Sendable {
  let oidcUnavailable: String
  let providerUnavailable: String
  let invalidRequest: String
  let unauthorized: String
  let accessDenied: String
}

/// Per-harness slash command capabilities (`TERMINAL_CHAT_COMMANDS`).
struct TerminalChatCommands: Decodable, Sendable {
  /// The command that picks how hard the agent thinks, and the levels it takes after it.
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

public struct TerminalChatLimits: Decodable, Sendable {
  public let `default`: Int
  public let step: Int
  public let min: Int
  public let streamMin: Int
  public let max: Int
  public let loadAheadScreens: Int

  public static var server: TerminalChatLimits { Contract.shared.terminal.chatLimits }
}

/// The SSE event names for a terminal's chat view stream (`TERMINAL_CHAT_EVENTS`).
struct TerminalChatEventNames: Decodable, Sendable {
  let snapshot: String
}

/// What the server takes from a terminal, and the actions Rex runs for the phone.
struct TerminalContract: Decodable, Sendable {
  struct Limit: Decodable, Sendable {
    let min: Int
    let max: Int
  }

  let limits: [String: Limit]
  let rexActions: [String]
  let rexStatuses: [String]
  /// Each agent CLI's command and the provider mark it shows, like `agy` and `antigravity`.
  let agentMarks: [AgentMark]
  let chatHarnesses: [String]
  let chatHarnessNames: [String]
  let chatCommands: [String: TerminalChatCommands]
  let chatDefaultCommands: TerminalChatCommands
  let chatCompactCommand: String
  let chatLimits: TerminalChatLimits
  let chatEvents: TerminalChatEventNames
  let chatAgentStates: [String]

  struct AgentMark: Decodable, Sendable {
    let command: String
    let mark: String
  }
  /// The palette color each terminal color takes in a theme without its own, like `panel` for
  /// `background`.
  let fromPalette: [String: String]

  func chatCommands(for harness: String?) -> TerminalChatCommands {
    guard let harness, let found = chatCommands[harness] else { return chatDefaultCommands }

    return found
  }

  /// A size kept within what the server takes for `cols` or `rows`.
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

/// The mascot's launch intro, as the installed web app and the desktop window play it: the moments its
/// eye turns on or off or looks aside, then how long it holds before fading.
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

/// One tone of the mascot mark: its colour, or none for the eye, which glows in the accent,
/// and its runs of pixels as [x, y, width] in a 64 pixel grid.
public struct MascotLayer: Decodable, Sendable {
  public let tone: String
  public let color: String?
  public let runs: [[Int]]

  public static var all: [MascotLayer] { Contract.shared.mascot }
}

/// A theme as the web app's appearance settings have it: built in, or one the owner made.
public struct VisorTheme: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  /// "dark" or "light".
  public let scheme: String
  /// `#rrggbb` colors by palette key, like `bg`, `panel` and `accent`.
  public let palette: [String: String]
  /// `#rrggbb` terminal colors by key, like `background` and `brightRed`: every one for a built-in
  /// theme, and only those it sets for one the owner made.
  public let terminal: [String: String]?

  public var light: Bool { scheme == "light" }

  /// The built-in themes, One Dark first.
  public static var builtIn: [VisorTheme] { Contract.shared.themes }

  public static var oneDark: VisorTheme {
    builtIn.first ?? VisorTheme(id: "one-dark", name: "One Dark", scheme: "dark", palette: [:])
  }

  /// Every terminal color by key: the theme's own, then for one the owner made, the rest from its
  /// palette as the web app's `terminalPalette` takes them, then One Dark's.
  public var terminalColors: [String: String] {
    let fromPalette = Contract.shared.terminal.fromPalette.compactMapValues { palette[$0] }

    return (Self.oneDark.terminal ?? [:]).merging(fromPalette) { $1 }.merging(terminal ?? [:]) { $1 }
  }

  public init(id: String, name: String, scheme: String, palette: [String: String], terminal: [String: String]? = nil) {
    self.id = id
    self.name = name
    self.scheme = scheme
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

/// The palette colour each kind of work stage, context part and the like takes, by its palette key.
public enum PaletteKeys {
  public static func stage(_ stage: String) -> String { Contract.shared.stageColors[stage] ?? "dim" }

  /// A part of a conversation's context, by the label the server gives it.
  public static func burden(_ label: String) -> String? { Contract.shared.burdenTones[label] }
}

/// Which mark a model provider draws, by the rule the web app's `ProviderIcon` uses.
public struct ProviderMarkRule: Decodable, Sendable {
  public let pattern: String
  /// The mark's name, as the app's `Provider-<name>` image.
  public let name: String

  /// The mark's image name for a provider, or nil for one without a mark.
  public static func image(for provider: String) -> String? {
    Contract.shared.providerMarks.first { provider.range(of: $0.pattern, options: .regularExpression) != nil }
      .map { "Provider-\($0.name)" }
  }
}
