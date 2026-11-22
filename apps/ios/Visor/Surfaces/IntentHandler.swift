import AppIntents
import VisorKit

/// The intents' work in the app: Ask Visor's question, and Stop and Approve from a Live Activity or
/// Siri on this phone's own Visor, which fail out loud rather than leave the owner thinking it worked.
struct IntentHandler: VisorIntentHandler {
  func talk() {
    AppModel.shared.sentinelCalled += 1
    AppModel.shared.open(.sentinel)
  }

  func ask() async throws { try await QuickAsk.shared.toggle() }

  func stop(_ key: String) async throws { try await AppModel.shared.ownClient().send(AppModel.path(key, "stop")) }

  func approve(_ key: String) async throws {
    try await AppModel.shared.ownClient().send(AppModel.path(key, "approve"))
    // Approve from Siri's Needs you snippet draws it again without the row.
    NeedsSnippetIntent.reload()
    AppModel.shared.live.refreshNeeds()
  }
}
