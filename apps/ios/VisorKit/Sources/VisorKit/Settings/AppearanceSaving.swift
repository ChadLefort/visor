import Foundation

extension VisorClient {
  // oxlint-disable-next-line visor/comments -- the server replaces the whole appearance on each save
  /// `POST /api/appearance` replaces the whole appearance, so this sends back what the dashboard holds, sidebar
  /// layouts and custom themes the phone doesn't model included, with `key` set to `value` or removed for nil.
  public func saveAppearance(_ key: String, _ value: JSONValue?) async throws {
    struct Listed: Decodable { let appearance: JSONValue? }

    let listed: Listed = try await get("/api/dashboard")
    var appearance = listed.appearance?.object ?? ["theme": .string(VisorTheme.oneDark.id), "custom": .array([])]

    appearance[key] = value

    let _: JSONValue = try await post("/api/appearance", JSONValue.object(appearance))
  }
}
