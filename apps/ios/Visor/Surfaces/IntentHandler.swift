import AppIntents
import VisorKit

/// The intents' work in the app: Ask Visor's question, and Stop, Approve, and Reply from a widget,
/// Live Activity, or Siri on this phone's own Visor, failing out loud rather than pretending it worked.
struct IntentHandler: VisorIntentHandler {
  func talk() { AppModel.shared.summonSentinel() }

  func ask() async throws { try await QuickAsk.shared.toggle() }

  func stop(_ key: String) async throws {
    let client = try AppModel.shared.ownClient()

    try await client.stop(key)
    await Surfaces.refresh(on: client)
  }

  func approve(_ key: String) async throws {
    let app = AppModel.shared
    let client = try app.ownClient()

    try await app.approve(key, on: client)
    await Surfaces.refresh(on: client)
  }

  func approveFromWidget(_ key: String) async throws {
    let app = AppModel.shared
    let client = try app.ownClient()

    try await BiometricConfirmation.confirm(reason: "Approve \(key) in Visor")
    try await app.approve(key, on: client)
    await Surfaces.refresh(on: client)
  }

  func replyFromWidget(_ key: String, answer: String) async throws {
    let client = try AppModel.shared.ownClient()

    try await client.sendMessage(answer, to: key)
    NeedsSnippetIntent.reload()
    await Surfaces.refresh(on: client)
  }
}
