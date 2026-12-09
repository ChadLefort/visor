import Foundation
import Observation
import VisorKit

/// Sends the keys the phone doesn't know back as read, with the revision. Switches save at once; typed changes wait for the save bar.
@Observable
final class SettingsStore {
  let read = Resource<SettingsSnapshot>()
  private(set) var pending: [SettingKey: JSONValue] = [:]
  var failure: String?

  var saved: [String: JSONValue] { read.value?.settings ?? [:] }

  var restartRequired: Bool { read.value?.restartRequired == true }

  var gitCommitModel: ModelReference? {
    value(.gitCommitModel)?.string.flatMap(ModelReference.init(rawValue:))
  }

  func load(_ client: VisorClient?) async { await read.load(client) { try await $0.settings() } }

  func value(_ key: SettingKey) -> JSONValue? { pending[key] ?? saved[key.rawValue] }

  func stage(_ key: SettingKey, _ value: JSONValue) {
    if let number = value.number, key.range?.allows(number) == false { return }

    pending[key] = value == (saved[key.rawValue] ?? .null) ? nil : value
  }

  func discard() { pending = [:] }

  func save(_ client: VisorClient?, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async {
    guard let client else { return }

    failure = nil

    do {
      try await write(client, now: now, remove: remove)
    } catch {
      failure = error.localizedDescription
      await load(client)
    }
  }

  func write(_ client: VisorClient, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async throws {
    let current: SettingsSnapshot

    if let value = read.value {
      current = value
    } else {
      current = try await client.settings()
      read.set(current)
    }

    var settings = current.settings

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) {
      settings[key.rawValue] = value == .null ? nil : value
    }

    for key in remove { settings[key.rawValue] = nil }

    read.set(try await client.save(SettingsUpdate(settings: settings, revision: current.revision)))
    pending = [:]
  }
}
