import Foundation

/// What a draft keeps once part of it is sent.
public enum DraftText {
  /// What was typed after `sent` while it went, as a slow upload leaves time for; all of `text` when
  /// the owner changed what was sent.
  public static func remaining(after sent: String, in text: String) -> String {
    guard text.hasPrefix(sent) else { return text }

    return String(text.dropFirst(sent.count).drop(while: \.isWhitespace))
  }
}
