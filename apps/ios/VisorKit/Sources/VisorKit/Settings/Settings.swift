import Foundation

public struct SettingsSnapshot: Codable, Sendable, Hashable {
  public let settings: [String: JSONValue]
  public let revision: Int

  public init(settings: [String: JSONValue], revision: Int) {
    self.settings = settings
    self.revision = revision
  }
}

extension VisorClient {
  public func settings() async throws -> SettingsSnapshot { try await get("/api/settings") }

  public func save(_ settings: SettingsSnapshot) async throws -> SettingsSnapshot {
    try await put("/api/settings", settings)
  }
}

public enum PromptCache {
  public static var choices: [ContractChoice] { Contract.shared.promptCaches.choices }
  public static var standard: String { Contract.shared.promptCaches.default.id }
}
