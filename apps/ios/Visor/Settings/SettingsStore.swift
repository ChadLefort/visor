import Foundation
import Observation
import VisorKit

/// The keys of Visor's settings the phone reads or changes, as the server names them.
enum SettingKey: String {
  case provider, model, homeCards, workflow, workflowDefaultMode, jiraEnabled, jiraIntervalMs
}

/// Visor's settings as the server keeps them. The phone changes a few keys and sends the rest back
/// as it read them, with the revision, so nothing it doesn't know about is lost. Switches save at
/// once; typed changes wait for the save bar, as on the web.
@Observable
final class SettingsStore {
  private(set) var saved: [String: JSONValue] = [:]
  private(set) var revision = 0
  private(set) var pending: [SettingKey: JSONValue] = [:]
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

  func value(_ key: SettingKey) -> JSONValue? { pending[key] ?? saved[key.rawValue] }

  /// Holds a typed change for the save bar.
  func stage(_ key: SettingKey, _ value: JSONValue) {
    pending[key] = value == saved[key.rawValue] ? nil : value
  }

  func discard() { pending = [:] }

  /// Saves the pending changes, or one switch at once, saying what went wrong.
  func save(_ client: VisorClient?, now: [SettingKey: JSONValue] = [:]) async {
    guard let client else { return }

    do {
      try await write(client, now: now)
    } catch {
      failure = error.localizedDescription
      await load(client)
    }
  }

  /// Saves the pending changes and `now` over the settings as Visor has them, reading them first
  /// when this store hasn't yet.
  func write(_ client: VisorClient, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async throws {
    if !loaded {
      let snapshot = try await client.get("/api/settings", as: Snapshot.self)

      saved = snapshot.settings
      revision = snapshot.revision
      loaded = true
    }

    var settings = saved

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key.rawValue] = value }

    for key in remove { settings[key.rawValue] = nil }

    let answer: Snapshot = try await client.put("/api/settings", Snapshot(settings: settings, revision: revision))

    saved = answer.settings
    revision = answer.revision
    pending = [:]
  }
}
