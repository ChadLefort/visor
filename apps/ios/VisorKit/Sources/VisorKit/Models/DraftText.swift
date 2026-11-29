import Foundation

public enum DraftText {
  public static func remaining(after sent: String, in text: String) -> String {
    guard text.hasPrefix(sent) else { return text }

    return String(text.dropFirst(sent.count).drop(while: \.isWhitespace))
  }
}
