import Foundation

extension VisorClient {
  public func saveAppearance(_ key: String, _ value: JSONValue?) async throws {
    try await changeAppearance { $0[key] = value }
  }

  public func saveTheme(_ theme: VisorTheme, everywhere: Bool) async throws {
    let saved = try JSONDecoder().decode(JSONValue.self, from: Self.encoder.encode(theme))

    try await changeAppearance { appearance in
      let others = appearance["custom"]?.array?.filter { $0["id"]?.string != theme.id } ?? []

      appearance["custom"] = .array(others + [saved])
      if everywhere { appearance["theme"] = .string(theme.id) }
    }
  }

  public func removeTheme(_ id: String) async throws {
    try await changeAppearance { appearance in
      appearance["custom"] = .array(appearance["custom"]?.array?.filter { $0["id"]?.string != id } ?? [])
      if appearance["theme"]?.string == id { appearance["theme"] = .string(ThemeChoice.defaultId) }
    }
  }

  // oxlint-disable-next-line visor/comments -- the server replaces the whole appearance on each save
  /// `POST /api/appearance` replaces the whole appearance, so this sends back what the dashboard holds, sidebar
  /// layouts and custom themes the phone doesn't model included, with the change made.
  private func changeAppearance(_ change: (inout [String: JSONValue]) -> Void) async throws {
    struct Listed: Decodable { let appearance: JSONValue? }

    let listed: Listed = try await get("/api/dashboard")
    var appearance = listed.appearance?.object ?? ["theme": .string(ThemeChoice.defaultId), "custom": .array([])]

    change(&appearance)

    let _: JSONValue = try await post("/api/appearance", JSONValue.object(appearance))
  }
}
