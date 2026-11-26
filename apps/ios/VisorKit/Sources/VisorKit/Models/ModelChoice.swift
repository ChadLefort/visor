import Foundation

/// The models a new chat can start on, and the one it starts on unless the owner picks another: the
/// default saved in Settings, or else the first offered.
public struct ModelChoice: Sendable {
  public let models: [ModelOption]
  public let defaultModel: ModelOption?

  /// Reads `/api/models/available`, which throws when it fails, and the saved default from
  /// `/api/settings`, which leaves the first model the default when it can't be read.
  public static func load(_ client: VisorClient) async throws -> ModelChoice {
    async let saved = try? client.settings().settings

    let models = try await client.get("/api/models/available", as: Catalog.self).models
    let settings = await saved

    return ModelChoice(
      models: models,
      defaultModel: models.first {
        $0.provider == settings?["provider"]?.string && $0.id == settings?["model"]?.string
      } ?? models.first)
  }

  private struct Catalog: Decodable {
    let models: [ModelOption]
  }
}

extension ModelOption {
  /// What a chat runs on with this model, as the web's `settingsForModel` picks it: the thinking level
  /// asked for while this model offers it, or else its first, and nothing for a model that offers none.
  public func settings(thinking: ThinkingLevel, fast: Bool? = nil) -> AgentSettings? {
    guard let level = thinkingLevels.contains(thinking) ? thinking : thinkingLevels.first else { return nil }

    return AgentSettings(provider: provider, modelId: id, thinkingLevel: level, fast: fast)
  }
}

/// `provider/modelId`, as persisted model settings like `gitCommitModel` name a model.
public struct ModelReference: Hashable, Sendable, RawRepresentable, Codable {
  public let provider: String
  public let modelId: String

  public var rawValue: String { "\(provider)/\(modelId)" }

  public init(provider: String, modelId: String) {
    self.provider = provider
    self.modelId = modelId
  }

  public init(_ option: ModelOption) {
    provider = option.provider
    modelId = option.id
  }

  public init?(rawValue: String) {
    guard
      !rawValue.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }),
      let slash = rawValue.firstIndex(of: "/"), slash > rawValue.startIndex
    else { return nil }

    let provider = String(rawValue[..<slash])
    let modelId = String(rawValue[rawValue.index(after: slash)...])

    let limits = Contract.shared.limits

    guard
      !provider.isEmpty, provider.count <= limits.modelProvider,
      provider == provider.trimmingCharacters(in: .whitespacesAndNewlines),
      !modelId.isEmpty, modelId.count <= limits.modelId,
      modelId == modelId.trimmingCharacters(in: .whitespacesAndNewlines)
    else { return nil }

    self.provider = provider
    self.modelId = modelId
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.singleValueContainer()
    let raw = try container.decode(String.self)

    guard let parsed = Self(rawValue: raw) else {
      throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid model reference: \(raw)")
    }

    self = parsed
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()

    try container.encode(rawValue)
  }
}
