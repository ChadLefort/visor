import Foundation

public struct ModelVisibility: Decodable, Sendable, Hashable {
  public let models: [ModelOption]
  public let chosen: [String: [String]]

  public func shows(_ model: ModelOption) -> Bool { chosen[model.provider]?.contains(model.id) ?? true }

  public func toggling(_ id: String, of provider: String, _ on: Bool) -> [String] {
    let listed = chosen[provider] ?? []

    return models.filter { $0.provider == provider }.map(\.id).filter { $0 == id ? on : listed.contains($0) }
  }
}

extension [ModelOption] {
  public var byProvider: [(provider: String, models: [ModelOption])] {
    reduce(into: [(provider: String, models: [ModelOption])]()) { groups, model in
      if let at = groups.firstIndex(where: { $0.provider == model.provider }) {
        groups[at].models.append(model)
      } else {
        groups.append((model.provider, [model]))
      }
    }
  }
}

extension VisorClient {
  public func modelVisibility() async throws -> ModelVisibility { try await get("/api/model-visibility") }

  public func showModels(_ chosen: [String]?, of provider: String) async throws -> ModelVisibility {
    nonisolated struct Choice: Encodable {
      let provider: String
      let chosen: [String]?

      func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)

        try container.encode(provider, forKey: .provider)
        try container.encode(chosen, forKey: .chosen)
      }

      enum CodingKeys: String, CodingKey { case provider, chosen }
    }

    return try await post("/api/model-visibility", Choice(provider: provider, chosen: chosen))
  }
}
