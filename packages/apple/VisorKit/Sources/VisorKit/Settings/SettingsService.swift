import Foundation

public enum SettingsService {
  public static let snapshot = Query<SettingsSnapshot>.get(
    QueryKey(Contract.shared.queryRoots.settings), "/api/settings")

  public static let file = Query<SettingsFile>.get(snapshot.key.appending("file"), "/api/settings/file")

  /// Saves these settings and shows them at once. A key without a value goes back to its default.
  public static func change(_ values: [String: JSONValue?]) -> Mutation<SettingsSnapshot> {
    show { settings in values.reduce(into: settings) { $0[$1.key] = $1.value } }
  }

  /// Puts one item in a list, or takes it out, and leaves the rest of the list as it's saved now.
  public static func change(_ key: SettingKey, _ item: String, included: Bool) -> Mutation<SettingsSnapshot> {
    show { settings in
      let others = (settings[key.rawValue]?.array ?? []).filter { $0.string != item }
      let next = included ? others + [.string(item)] : others
      var changed = settings

      changed[key.rawValue] = next.isEmpty ? nil : .array(next)

      return changed
    }
  }

  private static func show(
    _ edit: @escaping @Sendable ([String: JSONValue]) -> [String: JSONValue]
  ) -> Mutation<SettingsSnapshot> {
    change(edit).showing(snapshot) {
      SettingsSnapshot(settings: edit($0.settings), revision: $0.revision, restartRequired: $0.restartRequired)
    }
  }

  /// Puts the change on what is saved now. If another save lands in between, it goes onto those settings instead, once.
  public static func change(
    _ edit: @escaping @Sendable ([String: JSONValue]) -> [String: JSONValue]
  ) -> Mutation<SettingsSnapshot> {
    Mutation { client in
      do {
        return try await put(edit, client)
      } catch let error as VisorError where error.code == Contract.shared.settings.conflict {
        return try await put(edit, client)
      }
    }
    .inTurn(snapshot.key)
    .invalidating(ChatAgentService.defaults.key)
    .settling { $0.set(snapshot, $1) }
  }

  private static func put(
    _ edit: @Sendable ([String: JSONValue]) -> [String: JSONValue], _ client: VisorClient
  ) async throws -> SettingsSnapshot {
    let current = try await snapshot.run(on: client)

    return try await client.put(
      "/api/settings", SettingsUpdate(settings: edit(current.settings), revision: current.revision))
  }
}
