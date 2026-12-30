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
    grouped(by: \.provider).map { ($0.key, $0.items) }
  }
}

extension VisorClient {
  public func modelVisibility() async throws -> ModelVisibility { try await get("/api/model-visibility") }

  public func showModels(_ chosen: [String]?, of provider: String) async throws -> ModelVisibility {
    try await post(
      "/api/model-visibility",
      ["provider": JSONValue.string(provider), "chosen": chosen.map { .array($0.map(JSONValue.string)) } ?? .null])
  }
}
