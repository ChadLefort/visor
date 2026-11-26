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
  func approve(_ key: String) async throws
  func approveFromWidget(_ key: String) async throws
  func replyFromWidget(_ key: String, answer: String) async throws
}

@MainActor
enum VisorIntents {
  static var handler: (any VisorIntentHandler)?
}

/// Opens Sentinel and starts listening: the Action button, Control Center, the Lock Screen and Siri.
/// A control's intent runs in the widget extension unless it opens the app, so this one does.
struct TalkToVisorIntent: AppIntent {
  static let title: LocalizedStringResource = "Talk to Visor"
  static let description: IntentDescription? = IntentDescription("Opens Sentinel and starts listening.")
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    VisorIntents.handler?.talk()

    return .result()
  }
}

/// Asks Visor without opening the app: it listens until the owner pauses, then answers out loud, with
/// Sentinel's bars in the Dynamic Island. Pressing it again while it runs stops it.
// A control's intent runs in the widget extension unless it's a Live Activity's, which runs in the
// app, where the mic and the voice are.
struct AskVisorIntent: AudioRecordingIntent, LiveActivityIntent {
  static let title: LocalizedStringResource = "Ask Visor"
  static let description: IntentDescription? = IntentDescription(
    "Listens and answers out loud, with Sentinel in the Dynamic Island.")

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.ask()

    return .result()
  }
}

/// Opens what's waiting on the owner.
struct OpenNeedsYouIntent: AppIntent {
  static let title: LocalizedStringResource = "Open Needs you"
  static let description: IntentDescription? = IntentDescription("Opens what's waiting on you.")

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(DeepLink.needs.url))
  }
}

/// Opens Home's composer for a new chat.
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

/// Approves the stage waiting on the owner, from the Live Activity or Siri's Needs you snippet.
struct ApproveIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Approve"
  static let isDiscoverable = false
  // Approving starts work that changes code, so the phone unlocks first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String

  init() {}

  init(key: String) {
    self.key = key
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.approve(key)

    return .result()
  }
}

/// Approves a stage from an interactive widget after confirming with Face ID or passcode.
struct ApproveFromWidgetIntent: AppIntent {
  static let title: LocalizedStringResource = "Approve"
  static let isDiscoverable = false
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String

  init() {}

  init(key: String) {
    self.key = key
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    try await VisorIntents.handler?.approveFromWidget(key)

    return .result()
  }
}

/// Sends a Needs you quick reply from an interactive widget.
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
