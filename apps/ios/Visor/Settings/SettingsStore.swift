import Foundation
import Observation
import SwiftUI
import VisorKit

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

  func text(_ key: SettingKey) -> Binding<String> {
    Binding(
      get: { self.value(key)?.string ?? "" },
      set: { text in
        let trimmed = String(text.trimmingCharacters(in: .whitespaces).prefix(key.longest ?? .max))

        self.stage(key, trimmed.isEmpty ? .null : .string(trimmed))
      }
    )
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

    let staged = now.isEmpty && remove.isEmpty
    var settings = current.settings

    for (key, value) in staged ? pending : now { settings[key.rawValue] = value == .null ? nil : value }

    for key in remove { settings[key.rawValue] = nil }

    read.set(try await client.save(SettingsUpdate(settings: settings, revision: current.revision)))
    pending = staged ? [:] : pending.filter { now[$0.key] == nil && !remove.contains($0.key) }
  }
}
