import Foundation

public struct CodeHighlight: Decodable, Sendable, Hashable {
  public struct Token: Sendable, Hashable {
    public let text: String
    // oxlint-disable-next-line visor/comments -- the server's highlight colors are CSS hex strings
    /// `#rrggbb`, or `#rrggbbaa` from some themes and dim terminal text.
    public let color: String
    public let style: Int
    public let background: String?

    public var italic: Bool { style & 1 != 0 }
    public var bold: Bool { style & 2 != 0 }
    public var underline: Bool { style & 4 != 0 }
    public var strikethrough: Bool { style & 8 != 0 }

    init(text: String, color: String, style: Int, background: String? = nil) {
      self.text = text
      self.color = color
      self.style = style
      self.background = background
    }
  }

  public struct Request: Encodable, Sendable, Hashable {
    public let text: String
    public let path: String?
    public let language: String?
    public var theme: String?

    public init(text: String, path: String? = nil, language: String? = nil) {
      self.text = text
      self.path = path
      self.language = language
    }

    public var shown: String { language == "ansi" ? TerminalText.plain(text) : text }
  }

  public static var maxLength: Int { Contract.shared.limits.highlight }

  public let language: String
  public let theme: String
  public let background: String
  public let colors: [String]
  // oxlint-disable-next-line visor/comments -- the server's packed run format, measured as JavaScript strings are
  /// Each line's runs: `[length, color]`, `[length, color, style]` or `[length, color, style, background]`,
  /// lengths in UTF-16 units.
  public let lines: [[[Int]]]
  // oxlint-disable-next-line visor/comments -- the server sends ANSI output's plain text, which its runs index
  /// Terminal output without its escape sequences, which the runs cover instead of the text sent.
  public let text: String?

  public var foreground: String { colors.first ?? "" }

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
          style: run.count > 2 ? run[2] : 0,
          background: run.count > 3 && colors.indices.contains(run[3]) ? colors[run[3]] : nil))
      start = end
    }

    if start < units.count {
      tokens.append(Token(text: String(decoding: units[start...], as: UTF16.self), color: foreground, style: 0))
    }

    return tokens
  }
}
