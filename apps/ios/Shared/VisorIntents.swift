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
  func approveFromWidget(_ key: String, stage: String) async throws
  func replyFromWidget(_ key: String, answer: String) async throws
}

@MainActor
enum VisorIntents {
  static var handler: (any VisorIntentHandler)?
}

/// Opens the mascot and starts listening: the Action button, Control Center, the Lock Screen and Siri.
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

/// Asks Visor without opening the app: it listens until the owner pauses, then answers out loud, with
/// the mascot's bars in the Dynamic Island. Pressing it again while it runs stops it.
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

/// Stops the running item from its Live Activity or widget, in the app's process, signed in.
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

/// Approves the stage waiting on the owner, from the Live Activity or Siri's Needs you snippet: the
/// one it showed, which the server refuses once another waits.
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
