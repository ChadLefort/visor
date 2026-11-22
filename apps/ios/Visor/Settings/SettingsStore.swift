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
  let read = Resource<SettingsSnapshot>()
  private(set) var pending: [SettingKey: JSONValue] = [:]
  var failure: String?

  var saved: [String: JSONValue] { read.value?.settings ?? [:] }

  func load(_ client: VisorClient?) async { await read.load(client) { try await $0.settings() } }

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
    let current: SettingsSnapshot

    if let value = read.value {
      current = value
    } else {
      current = try await client.settings()
      read.set(current)
    }

    var settings = current.settings

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key.rawValue] = value }

    for key in remove { settings[key.rawValue] = nil }

    read.set(try await client.save(SettingsSnapshot(settings: settings, revision: current.revision)))
    pending = [:]
  }
}
