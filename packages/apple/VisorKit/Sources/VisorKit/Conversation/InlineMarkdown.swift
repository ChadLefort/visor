import Foundation

public enum InlineMarkdown {
  /// Links to anything but web, mail and relative addresses stay plain text, as on the web, since macOS would run what
  /// a `file:` link names.
  public static func read(_ line: String) -> AttributedString {
    var text =
      (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(line)

    for run in text.runs {
      if let scheme = run.link?.scheme, !["http", "https", "mailto"].contains(scheme.lowercased()) {
        text[run.range].link = nil
      }
    }

    return text
  }
}
