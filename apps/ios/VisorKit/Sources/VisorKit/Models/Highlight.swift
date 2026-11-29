import Foundation

public struct CodeHighlight: Decodable, Sendable, Hashable {
  public struct Token: Sendable, Hashable {
    public let text: String
    /// `#rrggbb`, or `#rrggbbaa` from some themes.
    public let color: String
    public let style: Int

    public var italic: Bool { style & 1 != 0 }
    public var bold: Bool { style & 2 != 0 }
    public var underline: Bool { style & 4 != 0 }
  }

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

  public static var maxLength: Int { Contract.shared.limits.highlight }

  public let language: String
  public let theme: String
  public let background: String
  /// The colors the runs name, the theme's foreground first.
  public let colors: [String]
  /// Each line's runs: `[length, color]` or `[length, color, style]`, lengths in UTF-16 units.
  public let lines: [[[Int]]]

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
          style: run.count > 2 ? run[2] : 0))
      start = end
    }

    if start < units.count {
      tokens.append(Token(text: String(decoding: units[start...], as: UTF16.self), color: foreground, style: 0))
    }

    return tokens
  }
}
