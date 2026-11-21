import Foundation
import Observation
import VisorKit

/// Visor's settings as the server keeps them. The phone changes a few keys and sends the rest back
/// as it read them, with the revision, so nothing it doesn't know about is lost. Switches save at
/// once; typed changes wait for the save bar, as on the web.
@Observable
final class SettingsStore {
  private(set) var saved: [String: JSONValue] = [:]
  private(set) var revision = 0
  /// Typed changes not saved yet, by key.
  private(set) var pending: [String: JSONValue] = [:]
  private(set) var loaded = false
  var failure: String?

  nonisolated struct Snapshot: Codable {
    let settings: [String: JSONValue]
    let revision: Int
  }

  func load(_ client: VisorClient?) async {
    guard let client, let snapshot = try? await client.get("/api/settings", as: Snapshot.self) else { return }

    saved = snapshot.settings
    revision = snapshot.revision
    loaded = true
  }

  func value(_ key: String) -> JSONValue? { pending[key] ?? saved[key] }

  /// Holds a typed change for the save bar.
  func stage(_ key: String, _ value: JSONValue) {
    pending[key] = value == saved[key] ? nil : value
  }

  func discard() { pending = [:] }

  /// Saves the pending changes, or one switch at once, saying what went wrong.
  func save(_ client: VisorClient?, now: [String: JSONValue] = [:], remove: Set<String> = []) async {
    guard let client else { return }

    do {
      try await write(client, now: now, remove: remove)
    } catch {
      failure = error.localizedDescription
      await load(client)
    }
  }

  /// Saves the pending changes and `now` over the settings as Visor has them, reading them first
  /// when this store hasn't yet.
  func write(_ client: VisorClient, now: [String: JSONValue] = [:], remove: Set<String> = []) async throws {
    if !loaded {
      let snapshot = try await client.get("/api/settings", as: Snapshot.self)

      saved = snapshot.settings
      revision = snapshot.revision
      loaded = true
    }

    var settings = saved

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key] = value }

    for key in remove { settings[key] = nil }

    let answer: Snapshot = try await client.put("/api/settings", Snapshot(settings: settings, revision: revision))

    saved = answer.settings
    revision = answer.revision
    pending = [:]
  }
}
