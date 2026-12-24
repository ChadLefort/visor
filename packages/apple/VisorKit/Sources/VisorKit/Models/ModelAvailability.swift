public struct ModelMark: Decodable, Sendable, Hashable {
  public enum Kind: String, Decodable, Sendable {
    case missing, refused
  }

  let provider: String
  let modelId: String
  public let kind: Kind
  public let reason: String

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /// As `unavailableModel` in `model-availability.ts` decides it.
  public static func unavailable(_ model: ModelReference, marks: [ModelMark], runnable: Set<String>?) -> ModelMark? {
    if let refused = marks.first(where: {
      $0.kind == .refused && $0.provider == model.provider && $0.modelId == model.modelId
    }) {
      return refused
    }

    guard let runnable, !runnable.contains(model.rawValue) else { return nil }

    let provider = Contract.shared.providerNames[model.provider] ?? model.provider

    return ModelMark(
      provider: model.provider, modelId: model.modelId, kind: .missing,
      reason: Sentences.shared.modelMissing.replacing("{provider}", with: provider))
  }
}

extension VisorClient {
  public func retry(_ model: ModelReference) async throws {
    try await send("/api/models/retry", ["provider": model.provider, "modelId": model.modelId])
  }
}
