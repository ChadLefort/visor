import AppIntents
import Foundation
import VisorKit

/// What the intents that run in the app's process do there. The app registers it at launch; the
/// widget extension, which builds the same intents for its buttons, has none.
@MainActor
protocol VisorIntentHandler {
  func talk()
  func ask() async throws
  func stop(_ key: String) async throws
  func approve(_ key: String, stage: String) async throws
  func stop(_ run: RunClaim) async throws
  func approve(_ run: RunClaim) async throws
  func approveFromWidget(_ key: String, stage: String) async throws
  func replyFromWidget(_ key: String, answer: String) async throws
}

@MainActor
enum VisorIntents {
  static var handler: (any VisorIntentHandler)?
}

/// A control's intent runs in the widget extension unless it opens the app, so this one does.
struct TalkToVisorIntent: AppIntent {
  static let title: LocalizedStringResource = "Talk to Visor"
  static let description: IntentDescription? = IntentDescription("Opens voice mode and starts listening.")
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    VisorIntents.handler?.talk()

    return .result()
  }
}

// Pinned to the app, where the mic and its handler are; a control's intent may otherwise run in the widget.
struct AskVisorIntent: AudioRecordingIntent, LiveActivityIntent {
  static let title: LocalizedStringResource = "Ask Visor"
  static let description: IntentDescription? = IntentDescription(
    "Listens and answers out loud, with Visor in the Dynamic Island.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  // What's said goes to an agent that can act on this Visor's machine, so a locked phone unlocks first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.ask()

    return .result()
  }
}

struct OpenNeedsYouIntent: AppIntent {
  static let title: LocalizedStringResource = "Open Needs you"
  static let description: IntentDescription? = IntentDescription("Opens what's waiting on you.")

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(DeepLink.needs.url))
  }
}

struct OpenNewChatIntent: AppIntent {
  static let title: LocalizedStringResource = "New Visor Chat"
  static let description: IntentDescription? = IntentDescription("Opens Visor to start a new chat.")

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(DeepLink.newChat.url))
  }
}

struct StopRunIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Stop"
  static let isDiscoverable = false
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String

  init() {}

  init(key: String) {
    self.key = key
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.stop(key)

    return .result()
  }
}

struct ApproveIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Approve"
  static let isDiscoverable = false
  // Approving starts work that changes code, so the phone unlocks first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String
  @Parameter(title: "Stage") var stage: String

  init() {}

  init(key: String, stage: String) {
    self.key = key
    self.stage = stage
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.approve(key, stage: stage)

    return .result()
  }
}

// oxlint-disable-next-line visor/comments -- AppIntents reads parameters from each concrete intent
/// A Live Activity button's claim on a run. Each intent declares its own parameters, which is where
/// AppIntents reads them.
nonisolated protocol RunClaimIntent: LiveActivityIntent {
  var key: String { get set }
  var stageId: String? { get set }
  var stage: String { get set }
  var runTitle: String { get set }
  var instanceURL: String? { get set }
  var instanceName: String? { get set }
  var mac: String { get set }
}

nonisolated extension RunClaimIntent {
  init(_ run: RunClaim) {
    self.init()
    key = run.key
    stageId = run.stageId
    stage = run.stage
    runTitle = run.title
    instanceURL = run.instance?.url
    instanceName = run.instance?.name
    mac = run.mac
  }

  var claim: RunClaim {
    RunClaim(
      key: key, stageId: stageId, stage: stage, title: runTitle,
      instance: instanceURL.map { RunsActivity.Run.Instance(url: $0, name: instanceName ?? "") }, mac: mac)
  }
}

struct StopActivityRunIntent: RunClaimIntent {
  static let title: LocalizedStringResource = "Stop"
  static let isDiscoverable = false
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String
  @Parameter(title: "Stage") var stageId: String?
  @Parameter(title: "Stage name") var stage: String
  @Parameter(title: "Title") var runTitle: String
  @Parameter(title: "Instance") var instanceURL: String?
  @Parameter(title: "Instance name") var instanceName: String?
  @Parameter(title: "Signature") var mac: String

  init() {}

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.stop(claim)

    return .result()
  }
}

struct ApproveActivityRunIntent: RunClaimIntent {
  static let title: LocalizedStringResource = "Approve"
  static let isDiscoverable = false
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String
  @Parameter(title: "Stage") var stageId: String?
  @Parameter(title: "Stage name") var stage: String
  @Parameter(title: "Title") var runTitle: String
  @Parameter(title: "Instance") var instanceURL: String?
  @Parameter(title: "Instance name") var instanceName: String?
  @Parameter(title: "Signature") var mac: String

  init() {}

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.approve(claim)

    return .result()
  }
}

struct ApproveFromWidgetIntent: AppIntent {
  static let title: LocalizedStringResource = "Approve"
  static let isDiscoverable = false
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String
  @Parameter(title: "Stage") var stage: String

  init() {}

  init(key: String, stage: String) {
    self.key = key
    self.stage = stage
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.approveFromWidget(key, stage: stage)

    return .result()
  }
}

struct ReplyFromWidgetIntent: AppIntent {
  static let title: LocalizedStringResource = "Reply"
  static let isDiscoverable = false
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String
  @Parameter(title: "Answer") var answer: String

  init() {}

  init(key: String, answer: String) {
    self.key = key
    self.answer = answer
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.replyFromWidget(key, answer: answer)

    return .result()
  }
}
