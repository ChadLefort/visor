import AppIntents
import Foundation

/// Opens Sentinel and starts listening: the Action button, Control Center, the Lock Screen and Siri.
struct TalkToVisorIntent: AppIntent {
  static let title: LocalizedStringResource = "Talk to Visor"
  static let description = IntentDescription("Opens Sentinel and starts listening.")

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(URL(string: "visor://sentinel")!))
  }
}

/// Asks Visor without opening the app: it listens until the owner pauses, then answers out loud, with
/// Sentinel's bars in the Dynamic Island. Pressing it again while it runs stops it.
struct AskVisorIntent: AudioRecordingIntent {
  static let title: LocalizedStringResource = "Ask Visor"
  static let description = IntentDescription("Listens and answers out loud, with Sentinel in the Dynamic Island.")

  func perform() async throws -> some IntentResult {
    #if !WIDGETS
      try await QuickAsk.shared.toggle()
    #endif

    return .result()
  }
}

/// Opens what's waiting on the owner.
struct OpenNeedsYouIntent: AppIntent {
  static let title: LocalizedStringResource = "Open Needs you"
  static let description = IntentDescription("Opens what's waiting on you.")

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(URL(string: "visor://needs")!))
  }
}

/// Stops the running item from its Live Activity, in the app's process, signed in.
struct StopRunIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Stop"
  static let isDiscoverable = false
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation") var key: String

  init() {}

  init(key: String) {
    self.key = key
  }

  func perform() async throws -> some IntentResult {
    #if !WIDGETS
      await AppModel.shared.stopNow(key)
    #endif

    return .result()
  }
}

/// Approves the stage waiting on the owner, from a Live Activity that ended needing approval.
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

  func perform() async throws -> some IntentResult {
    #if !WIDGETS
      await AppModel.shared.approveNow(key)
    #endif

    return .result()
  }
}
