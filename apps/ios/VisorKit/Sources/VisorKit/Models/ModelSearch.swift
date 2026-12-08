import Foundation

// oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
/// `/model`'s lookup, as `findModel` in `model-search.ts` does it.
public enum ModelSearch {
  public static func find(_ models: [ModelOption], typed: String) -> ModelOption? {
    let query = typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !query.isEmpty else { return nil }

    return models.first { $0.id.lowercased() == query || $0.name.lowercased() == query }
      ?? models.first { $0.name.lowercased().contains(query) || $0.id.lowercased().contains(query) }
  }
}
