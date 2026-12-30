import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class SettingsStore {
  private var queries: QueryStore?
  private var staged: [URL?: [SettingKey: JSONValue]] = [:]
  var failure: String?

  var pending: [SettingKey: JSONValue] { staged[queries?.client?.server.origin] ?? [:] }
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

    staged[queries?.client?.server.origin, default: [:]][key] = value == (saved[key.rawValue] ?? .null) ? nil : value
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

  func discard() { staged[queries?.client?.server.origin] = nil }

  func names(_ key: SettingKey) -> [String] { value(key)?.array?.compactMap(\.string) ?? [] }

  func save(_ queries: QueryStore, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async {
    await attempt(queries) { try await write(queries, now: now, remove: remove) }
  }

  func save(_ queries: QueryStore, _ item: String, in key: SettingKey, included: Bool) async {
    await attempt(queries) { _ = try await queries.mutate(SettingsService.change(key, item, included: included)) }
  }

  func saveAppearance(_ app: AppModel, _ key: String, _ value: JSONValue?) async {
    guard let client = app.client else { return }

    do {
      try await client.saveAppearance(key, value)
      await app.live.refresh()
    } catch {
      failure = error.localizedDescription
    }
  }

  private func attempt(_ queries: QueryStore, _ save: () async throws -> Void) async {
    failure = nil

    do {
      try await save()
    } catch {
      failure = error.localizedDescription
      queries.invalidate(SettingsService.snapshot.key)
    }
  }

  func write(_ queries: QueryStore, now: [SettingKey: JSONValue] = [:], remove: Set<SettingKey> = []) async throws {
    let origin = queries.client?.server.origin
    let all = now.isEmpty && remove.isEmpty
    let chosen = all ? staged[origin] ?? [:] : now
    var changes: [String: JSONValue?] = [:]

    for (key, value) in chosen { changes.updateValue(value == .null ? nil : value, forKey: key.rawValue) }

    for key in remove { changes.updateValue(nil, forKey: key.rawValue) }

    _ = try await queries.mutate(SettingsService.change(changes))
    staged[origin] = staged[origin]?.filter { key, value in
      all ? chosen[key] != value : now[key] == nil && !remove.contains(key)
    }
  }
}
