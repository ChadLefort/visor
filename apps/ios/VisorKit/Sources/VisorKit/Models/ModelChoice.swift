import Foundation

/// The models a new chat can start on, and the one it starts on unless the owner picks another: the
/// default saved in Settings, or else the first offered.
public struct ModelChoice: Sendable {
  public let models: [ModelOption]
  public let defaultModel: ModelOption?

  /// Reads `/api/models/available`, which throws when it fails, and the saved default from
  /// `/api/settings`, which leaves the first model the default when it can't be read.
  public static func load(_ client: VisorClient) async throws -> ModelChoice {
    async let saved = try? client.get("/api/settings", as: Saved.self)

    let models = try await client.get("/api/models/available", as: Catalog.self).models
    let settings = await saved?.settings

    return ModelChoice(
      models: models,
      defaultModel: models.first { $0.provider == settings?.provider && $0.id == settings?.model } ?? models.first)
  }

  private struct Catalog: Decodable {
    let models: [ModelOption]
  }

  private struct Saved: Decodable {
    struct Values: Decodable {
      let provider: String?
      let model: String?
    }

    let settings: Values
  }
}

extension ModelOption {
  /// What a chat runs on with this model, as the web's `settingsForModel` picks it: the thinking level
  /// asked for while this model offers it, or else its first.
  public func settings(thinking: ThinkingLevel, fast: Bool? = nil) -> AgentSettings {
    AgentSettings(
      provider: provider, modelId: id,
      thinkingLevel: thinkingLevels.contains(thinking) ? thinking : thinkingLevels.first ?? .off, fast: fast)
  }
}
