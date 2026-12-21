import Foundation

// oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
/// Model lookups as `model-search.ts` does them: `find` is `/model`'s `findModel`, `mentions` is `modelMatches`
/// in its `handle` mode, and `matches(_:words:)` is the settings picker's filter, its `words` mode.
public enum ModelSearch {
  public static func find(_ models: [ModelOption], typed: String) -> ModelOption? {
    let query = typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !query.isEmpty else { return nil }

    return models.first { $0.id.lowercased() == query || $0.name.lowercased() == query }
      ?? models.first { $0.name.lowercased().contains(query) || $0.id.lowercased().contains(query) }
  }

  public static func matches(_ model: ModelOption, words query: String) -> Bool {
    let text = [model.name, model.id, model.provider].joined(separator: " ").lowercased()

    return query.lowercased().split(whereSeparator: \.isWhitespace).allSatisfy { text.contains($0) }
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
