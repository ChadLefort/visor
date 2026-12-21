import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class SettingsStore {
  private var queries: QueryStore?
  private(set) var pending: [SettingKey: JSONValue] = [:]
  var failure: String?

  var read: Cached<SettingsSnapshot>? { queries?[SettingsService.snapshot] }
  var snapshot: SettingsSnapshot? { read?.value }
  var problem: String? { read?.problem }
  var saved: [String: JSONValue] { snapshot?.settings ?? [:] }

  var restartRequired: Bool { snapshot?.restartRequired == true }

  var gitCommitModel: ModelReference? {
    value(.gitCommitModel)?.string.flatMap(ModelReference.init(rawValue:))
  }

  func load(_ queries: QueryStore) async {
    self.queries = queries
    await queries[SettingsService.snapshot].load()
  }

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

  func save(_ queries: QueryStore, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async {
    failure = nil

    do {
      try await write(queries, now: now, remove: remove)
    } catch {
      failure = error.localizedDescription
      queries.invalidate(SettingsService.snapshot.key)
    }
  }

  func write(_ queries: QueryStore, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async throws {
    let current = try await queries.fetch(SettingsService.snapshot)

    let staged = now.isEmpty && remove.isEmpty
    var settings = current.settings

    for (key, value) in staged ? pending : now { settings[key.rawValue] = value == .null ? nil : value }

    for key in remove { settings[key.rawValue] = nil }

    _ = try await queries.mutate(SettingsService.save(SettingsUpdate(settings: settings, revision: current.revision)))
    pending = staged ? [:] : pending.filter { now[$0.key] == nil && !remove.contains($0.key) }
  }
}
