import Observation
import VisorKit

@Observable
final class BeszelForm {
  static let tokenNote = "In PocketBase admin at /_/, impersonate a read-only user with a long duration."

  let read = Resource<BeszelSettings>()
  var draft = ConnectorDraft()
  private(set) var busy = false

  var saved: BeszelSettings? { read.value }
  var changes: Int { saved.map { draft.changes(from: $0.url) } ?? 0 }

  var canSave: Bool {
    !busy && !draft.typedURL.isEmpty && (saved?.tokenSet == true || !draft.typedToken.isEmpty)
  }

  func reset() { draft = ConnectorDraft(url: saved?.url) }

  func load(_ app: AppModel) async {
    await read.load(app.client) {
      let answer = try await $0.beszel()

      if changes == 0 { draft = ConnectorDraft(url: answer.url) }

      return answer
    }
  }

  func save(_ app: AppModel) async {
    await send(.connect(url: draft.typedURL, token: draft.newToken), "Couldn't save Beszel", app)
  }

  func disconnect(_ app: AppModel) async { await send(.disconnect, "Couldn't disconnect Beszel", app) }

  private func send(_ update: BeszelUpdate, _ what: String, _ app: AppModel) async {
    busy = true
    defer { busy = false }

    if let answer = await app.attempt(what, { try await $0.save(update) }) {
      read.set(answer)
      reset()
      await app.homeSources.loadServers()
    }
  }
}
