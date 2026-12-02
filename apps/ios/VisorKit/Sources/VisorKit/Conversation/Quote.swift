import Foundation

// oxlint-disable-next-line visor/comments
/// Writes a comment's quote as the web's `quotedMessage` in `QuoteContext.tsx` does.
public enum Quote {
  static let maxLength = 4000

  public static func kept(_ text: String) -> String? {
    let kept = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxLength))

    return kept.isEmpty ? nil : kept
  }

  public static func message(_ quote: String, _ content: String) -> String {
    quote.split(separator: "\n", omittingEmptySubsequences: false).map { "> \($0)" }.joined(separator: "\n")
      + "\n\n" + content
  }
}
