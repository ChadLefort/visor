import Foundation

/// Code colored by Visor's Shiki themes, from `/api/code/highlight`: each line as runs of a length
/// and a color from `colors`, laid over the text the client already has, so a code view, a diff or
/// the editor draws it without a highlighter of its own.
public struct CodeHighlight: Decodable, Sendable, Hashable {
  /// A run of a line's text in one color.
  public struct Token: Sendable, Hashable {
    public let text: String
    /// `#rrggbb`, or `#rrggbbaa` from some themes.
    public let color: String
    /// Shiki's bits: 1 italic, 2 bold, 4 underline.
    public let style: Int

    public var italic: Bool { style & 1 != 0 }
    public var bold: Bool { style & 2 != 0 }
    public var underline: Bool { style & 4 != 0 }
  }

  /// What to color: the text and the file it's from, whose name picks the language, or a language by
  /// Shiki's name. The theme is the owner's unless one is named.
  public struct Request: Encodable, Sendable, Hashable {
    public let text: String
    public let path: String?
    public let language: String?

    public init(text: String, path: String? = nil, language: String? = nil) {
      self.text = text
      self.path = path
      self.language = language
    }
  }

  /// The most characters the server colors at once; longer text stays plain.
  public static var maxLength: Int { Contract.shared.highlightLength }

  public let language: String
  public let theme: String
  public let background: String
  /// The colors the runs name, the theme's foreground first.
  public let colors: [String]
  /// Each line's runs: `[length, color]` or `[length, color, style]`, lengths in UTF-16 units.
  public let lines: [[[Int]]]
  /// For a file read from disk, the revision that was colored.
  public let revision: String?

  public var foreground: String { colors.first ?? "" }

  /// Line `index`'s text as its runs; whatever the runs don't reach stays in the foreground. Nil for
  /// a line the answer doesn't have, as when the text changed since.
  public func tokens(line index: Int, text: String) -> [Token]? {
    guard lines.indices.contains(index) else { return nil }

    let units = Array(text.utf16)
    var start = 0
    var tokens: [Token] = []

    for run in lines[index] where run.count >= 2 {
      let end = min(units.count, start + max(0, run[0]))

      tokens.append(
        Token(
          text: String(decoding: units[start..<end], as: UTF16.self),
          color: colors.indices.contains(run[1]) ? colors[run[1]] : foreground,
          style: run.count > 2 ? run[2] : 0))
      start = end
    }

    if start < units.count {
      tokens.append(Token(text: String(decoding: units[start...], as: UTF16.self), color: foreground, style: 0))
    }

    return tokens
  }
}
