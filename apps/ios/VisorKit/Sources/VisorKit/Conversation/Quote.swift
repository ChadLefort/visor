import Foundation

public enum Quote {
  public static func kept(_ text: String) -> String? {
    let kept = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(ServerLimits.server.quote))

    return kept.isEmpty ? nil : kept
  }

  public static func message(_ quote: String, _ content: String) -> String {
    quote.split(separator: "\n", omittingEmptySubsequences: false).map { "> \($0)" }.joined(separator: "\n")
      + "\n\n" + content
  }
}
