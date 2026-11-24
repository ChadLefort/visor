import Foundation

/// What the app shares with the web app, from `contract.json`, which `tooling/ios-contract.ts`
/// writes: the tool catalog, the Sentinel mark, the themes, the provider marks, the file types each
/// viewer takes, and the limits and patterns the server checks that the app mirrors.
struct Contract: Decodable, Sendable {
  let tools: [String: ToolInfo]
  let renamed: [String: String]
  let sentinel: [SentinelLayer]
  let themes: [VisorTheme]
  let providerMarks: [ProviderMarkRule]
  let media: [String: [String]]
  let events: [String]
  let terminal: TerminalContract
  let needKinds: [String]
  let needActions: NeedActions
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
  let checkStates: [String: GithubCheckState.Words]
  let voiceMarker: String
  let rail: RailContract
  let weatherWords: [String: String]
  let search: SearchRules
  let snooze: SnoozeRules
  let greetingHours: GreetingHours
  let typing: TypingPace
  let look: SentinelLook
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
  let instanceIcons: [String]
  let notifications: NotificationButtons
  let savedImage: String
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

extension Contract {
  /// A pattern from the contract read as the server's JavaScript reads it, with `\d` and `\w` ASCII only.
  static func regex(_ source: String) -> Regex<AnyRegexOutput>? {
    (try? Regex(source))?.asciiOnlyDigits().asciiOnlyWordCharacters()
  }
}

/// The stages Jira's common status names and its status categories stand for, as the web guesses them.
struct JiraStages: Decodable, Sendable {
  let named: [String: String]
  let categories: [String: String]
}

/// What the server takes from a terminal, and the actions Rex runs for the phone.
struct TerminalContract: Decodable, Sendable {
  struct Limit: Decodable, Sendable {
    let min: Int
    let max: Int
  }

  let limits: [String: Limit]
  let rexActions: [String]
  /// The palette color each terminal color takes in a theme without its own, like `panel` for
  /// `background`.
  let fromPalette: [String: String]

  /// A size kept within what the server takes for `cols` or `rows`.
  static func clamp(_ value: Int, _ key: String) -> Int {
    guard let limit = Contract.shared.terminal.limits[key] else { return value }

    return min(max(value, limit.min), limit.max)
  }
}

/// How fast typed text types and the pupil reads along with it, as the web's `TypedText` and
/// `sentinel-eye` pace them.
public struct TypingPace: Decodable, Sendable {
  let letterMs: Int
  let idleMs: Int
  let reach: Int

  /// How long each letter takes.
  public static var letter: Duration { .milliseconds(Contract.shared.typing.letterMs) }
  /// How long the pupil keeps looking down after the last letter.
  public static var idle: Duration { .milliseconds(Contract.shared.typing.idleMs) }
  /// How far the pupil looks either side as it reads, in mark pixels.
  public static var reach: Int { Contract.shared.typing.reach }

  /// Where the pupil looks to read a point `across` a line, from 0 at its start to 1 at its end, as the
  /// web's `readingColumn` does. Halves round up, as JavaScript's `Math.round` rounds them.
  public static func column(across: Double) -> Int {
    let reach = Double(Self.reach)

    return Int((-reach + 2 * reach * min(1, max(0, across)) + 0.5).rounded(.down))
  }
}

/// How far Sentinel's pupil looks either side as it scans and glances around, as the web's loader and
/// the site's Sentinel do.
public struct SentinelLook: Decodable, Sendable {
  let reach: Int

  /// In mark pixels.
  public static var reach: Int { Contract.shared.look.reach }
}

/// One tone of the Sentinel mark: its colour, or none for the eye, which glows in the accent,
/// and its runs of pixels as [x, y, width] in a 64 pixel grid.
public struct SentinelLayer: Decodable, Sendable {
  public let tone: String
  public let color: String?
  public let runs: [[Int]]

  public static var all: [SentinelLayer] { Contract.shared.sentinel }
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

/// The text on a badge, dark on a light badge and white on a dark one whatever the theme, as the
/// web's `badgeInk` picks it.
public struct BadgeInk: Decodable, Sendable {
  let lightest: Double
  let dark: String
  let light: String

  /// The ink for a badge of `#rrggbb` `hex`.
  public static func on(_ hex: String) -> String {
    let ink = Contract.shared.badgeInk

    return (RGB(hex: hex)?.luminance ?? 0) > ink.lightest ? ink.dark : ink.light
  }
}

/// The palette colour each kind of work stage, context part and the like takes, by its palette key.
public enum PaletteKeys {
  /// A work stage's, shared by Jira's lanes and pull requests.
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
