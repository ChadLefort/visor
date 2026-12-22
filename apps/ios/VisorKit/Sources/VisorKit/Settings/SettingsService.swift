import Foundation

public enum SettingsService {
  public static let snapshot = Query<SettingsSnapshot>.get(
    QueryKey(Contract.shared.queryRoots.settings), "/api/settings")

  public static func save(_ update: SettingsUpdate) -> Mutation<SettingsSnapshot> {
    Mutation { try await put(update, $0) }.invalidating(ChatAgentService.defaults.key).settling { $0.set(snapshot, $1) }
  }

  public static func change(_ values: [String: JSONValue?]) -> Mutation<SettingsSnapshot> {
    Mutation { client in
      let current = try await snapshot.run(on: client)
      var next = current.settings

      for (key, value) in values { next[key] = value }

      return try await put(SettingsUpdate(settings: next, revision: current.revision), client)
    }
    .invalidating(ChatAgentService.defaults.key)
    .settling { $0.set(snapshot, $1) }
  }

  private static func put(_ update: SettingsUpdate, _ client: VisorClient) async throws -> SettingsSnapshot {
    try await client.put("/api/settings", update)
  }
}
