import Observation
import VisorKit

@Observable
final class HomeAssistantForm {
  let read = Resource<HomeAssistant>()
  var draft = ConnectorDraft()
  private(set) var busy = false
  private(set) var setupCode: String?

  var saved: HomeAssistant? { read.value }
  var changes: Int { saved.map { draft.changes(from: $0.url) } ?? 0 }
  var canSave: Bool { tokenValid && !busy }

  private var tokenValid: Bool {
    draft.token.isEmpty || draft.typedToken.count >= ServerLimits.server.homeAssistantToken
  }

  var tokenNote: String {
    tokenValid
      ? "Make one in your Home Assistant profile, Security tab."
      : "That's too short for a Home Assistant access token."
  }

  var voiceNote: String {
    if saved?.address == nil {
      return "Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach Visor."
    }

    if setupCode != nil {
      return
        "Shown once. Paste it into Home Assistant's Visor integration, then pick Visor as a voice assistant's conversation agent."
    }

    return "Each day's requests share one chat."
  }

  func reset() { draft = ConnectorDraft(url: saved?.url) }

  func load(_ app: AppModel) async {
    await read.load(app.client) {
      let answer = try await $0.homeAssistant()

      if changes == 0 { draft = ConnectorDraft(url: answer.url) }

      return answer
    }
  }

  // oxlint-disable-next-line visor/comments -- the settings route keeps every field a request leaves out
  /// Leaving the token out keeps the saved one at the same address, and the model, fast mode and light rings stay as they are.
  func save(_ app: AppModel) async {
    await run("Couldn't save Home Assistant", app) { client in
      read.set(try await client.save(HomeAssistantUpdate(url: draft.typedURL, token: draft.newToken)))
      reset()
    }
  }

  func createVoiceKey(_ app: AppModel) async {
    await run("Couldn't make a voice setup code", app) { client in
      setupCode = try await client.makeVoiceKey()
      read.set(try await client.homeAssistant())
    }
  }

  func removeVoiceKey(_ app: AppModel) async {
    await run("Couldn't turn off voice", app) { client in
      setupCode = nil
      read.set(try await client.removeVoiceKey())
    }
  }

  private func run(_ what: String, _ app: AppModel, _ action: (VisorClient) async throws -> Void) async {
    busy = true
    defer { busy = false }

    await app.attempt(what, action)
  }
}
