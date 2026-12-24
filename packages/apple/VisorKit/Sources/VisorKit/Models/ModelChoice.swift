import Foundation

public struct ModelChoice: Sendable {
  public let models: [ModelOption]
  public let hidden: [ModelOption]
  public let defaultModel: ModelOption?
  public let favorites: [ModelReference]
  public let runnable: Set<String>?

  public static func load(_ client: VisorClient) async throws -> ModelChoice {
    async let saved = try? SettingsService.snapshot.run(on: client).settings

    let catalog = try await client.get("/api/models/available", as: Catalog.self)
    let models = catalog.models
    let hidden = catalog.hidden ?? []
    let settings = await saved
    let all = models + hidden

    return ModelChoice(
      models: models,
      hidden: hidden,
      defaultModel: all.first {
        $0.provider == settings?[SettingKey.provider.rawValue]?.string
          && $0.id == settings?[SettingKey.model.rawValue]?.string
      } ?? models.first,
      favorites: (catalog.preferences?.favorites ?? []).compactMap(ModelReference.init(rawValue:)),
      runnable: catalog.runnable)
  }

  private struct Catalog: Decodable {
    struct Preferences: Decodable {
      let favorites: [String]
    }

    let models: [ModelOption]
    let hidden: [ModelOption]?
    let preferences: Preferences?
    let runnable: Set<String>?
  }
}

extension VisorClient {
  public func favor(_ model: ModelReference, _ favorite: Bool) async throws -> [ModelReference] {
    nonisolated struct Change: Encodable {
      let provider: String
      let modelId: String
      let favorite: Bool
    }
    nonisolated struct Favorites: Decodable { let favorites: [String] }

    let change = Change(provider: model.provider, modelId: model.modelId, favorite: favorite)

    return try await post("/api/model-favorites", change, as: Favorites.self).favorites
      .compactMap(ModelReference.init(rawValue:))
  }
}

extension ModelOption {
  public func settings(thinking: ThinkingLevel, fast: Bool? = nil) -> AgentSettings? {
    guard let level = thinkingLevels.contains(thinking) ? thinking : thinkingLevels.first else { return nil }

    return AgentSettings(provider: provider, modelId: id, thinkingLevel: level, fast: fast)
  }
}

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
