import Foundation

// oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
/// Model lookups as `model-search.ts` does them: `find` is `/model`'s `findModel`, and `mentions` is
/// `modelMatches` in its `handle` mode.
public enum ModelSearch {
  public static func find(_ models: [ModelOption], typed: String) -> ModelOption? {
    let query = typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !query.isEmpty else { return nil }

    return models.first { $0.id.lowercased() == query || $0.name.lowercased() == query }
      ?? models.first { $0.name.lowercased().contains(query) || $0.id.lowercased().contains(query) }
  }

  public static func mentions(_ model: ModelOption, query: String) -> Bool {
    let wanted = handle(query)

    return wanted.isEmpty || [model.name, model.id, model.reference].contains { handle($0).contains(wanted) }
  }

  private static func handle(_ text: String) -> String {
    var handle = ""

    for scalar in text.lowercased().unicodeScalars where kept(scalar) { handle.unicodeScalars.append(scalar) }

    return handle
  }

  private static func kept(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.properties.generalCategory {
    case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber,
      .letterNumber, .otherNumber:
      true
    default: false
    }
  }
}
