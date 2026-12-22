import Foundation

public struct CodeToken: Equatable, Sendable {
  public enum Role: String, Equatable, Sendable {
    case controlKeyword
    case keyword
    case string
    case number
    case comment
    case function
    case variable
    case type
  }

  public let range: NSRange
  public let role: Role

  public init(range: NSRange, role: Role) {
    self.range = range
    self.role = role
  }
}

public enum CodeTokenizer {
  public static func tokenize(_ text: String, language: String?) -> [CodeToken] {
    let normalized = language?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""

    if ["bash", "sh", "zsh", "shell", "fish"].contains(normalized) {
      return tokenizeBash(text)
    }

    return tokenizeGeneral(text, language: normalized)
  }

  private static let bashControl: Set<String> = [
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case", "esac",
    "return", "exit", "break", "continue",
  ]

  private static let bashKeywords: Set<String> = [
    "function", "local", "export", "readonly", "declare", "typeset", "unset", "shift", "true", "false",
    "set", "source", "eval", "exec", "trap",
  ]

  private static let bashBuiltins: Set<String> = [
    "echo", "printf", "cd", "pwd", "read", "test", "alias", "unalias", "type", "command", "builtin",
    "pushd", "popd", "dirs", "kill", "wait", "jobs", "fg", "bg",
  ]

  private static func tokenizeBash(_ text: String) -> [CodeToken] {
    let source = text as NSString
    let length = source.length
    var tokens: [CodeToken] = []
    var index = 0

    while index < length {
      let unit = source.character(at: index)

      if unit == 0x23, index == 0 || isWhitespace(source.character(at: index - 1)) {
        let end = lineEnd(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .comment))
        index = end

        continue
      }

      if unit == 0x27 {
        let end = scanQuoted(in: source, from: index, quote: 0x27, allowsEscape: false)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .string))
        index = end

        continue
      }

      if unit == 0x22 {
        index = scanDoubleQuotedBash(in: source, from: index, into: &tokens)

        continue
      }

      if unit == 0x24 {
        let end = scanBashVariable(in: source, from: index)

        if end > index + 1 {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .variable))
          index = end

          continue
        }
      }

      if isDigit(unit), index == 0 || !isIdentifierPart(source.character(at: index - 1)) {
        let end = scanNumber(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .number))
        index = end

        continue
      }

      if isIdentifierStart(unit) {
        let end = scanIdentifier(in: source, from: index)
        let word = source.substring(with: NSRange(location: index, length: end - index))

        if end < length, source.character(at: end) == 0x3D {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .variable))
        } else if bashControl.contains(word) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .controlKeyword))
        } else if bashKeywords.contains(word) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .keyword))
        } else if bashBuiltins.contains(word) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .function))
        }

        index = end

        continue
      }

      index += 1
    }

    return tokens
  }

  private static func scanDoubleQuotedBash(in source: NSString, from start: Int, into tokens: inout [CodeToken]) -> Int
  {
    let length = source.length
    var index = start + 1
    var segmentStart = start

    while index < length {
      let unit = source.character(at: index)

      if unit == 0x5C, index + 1 < length {
        index += 2

        continue
      }

      if unit == 0x24 {
        let varEnd = scanBashVariable(in: source, from: index)

        if varEnd > index + 1 {
          if index > segmentStart {
            tokens.append(
              CodeToken(range: NSRange(location: segmentStart, length: index - segmentStart), role: .string))
          }

          tokens.append(CodeToken(range: NSRange(location: index, length: varEnd - index), role: .variable))
          index = varEnd
          segmentStart = varEnd

          continue
        }
      }

      if unit == 0x22 {
        index += 1

        break
      }

      index += 1
    }

    if index > segmentStart {
      tokens.append(CodeToken(range: NSRange(location: segmentStart, length: index - segmentStart), role: .string))
    }

    return index
  }

  private static func scanBashVariable(in source: NSString, from start: Int) -> Int {
    let length = source.length

    guard start + 1 < length else { return start + 1 }

    let next = source.character(at: start + 1)

    if next == 0x7B {
      var index = start + 2

      while index < length, source.character(at: index) != 0x7D { index += 1 }

      return index < length ? index + 1 : index
    }

    if [0x3F, 0x24, 0x21, 0x23, 0x40, 0x2A, 0x2D].contains(next) || isDigit(next) {
      return start + 2
    }

    guard isIdentifierStart(next) else { return start + 1 }

    return scanIdentifier(in: source, from: start + 1)
  }

  private static let controlKeywords: Set<String> = [
    "if", "else", "elif", "for", "while", "do", "switch", "case", "default", "break", "continue",
    "return", "throw", "try", "catch", "finally", "import", "export", "from", "as", "guard", "defer",
    "await", "yield", "match", "in", "of", "where",
  ]

  private static let definitionKeywords: Set<String> = [
    "const", "let", "var", "function", "func", "def", "class", "struct", "enum", "interface", "type",
    "protocol", "extension", "actor", "fn", "pub", "private", "public", "internal", "fileprivate",
    "static", "final", "async", "mutating", "nonisolated", "true", "false", "null", "nil", "none",
    "None", "True", "False", "undefined", "this", "self", "Self", "super", "new", "void", "typeof",
  ]

  private static func tokenizeGeneral(_ text: String, language: String) -> [CodeToken] {
    let source = text as NSString
    let length = source.length
    let hashComments = ["py", "python", "ruby", "rb", "yaml", "yml", "toml", "r", "perl"].contains(language)
    let dashComments = language == "sql"
    var tokens: [CodeToken] = []
    var index = 0

    while index < length {
      let unit = source.character(at: index)

      if unit == 0x2F, index + 1 < length, source.character(at: index + 1) == 0x2F {
        let end = lineEnd(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .comment))
        index = end

        continue
      }

      if unit == 0x2F, index + 1 < length, source.character(at: index + 1) == 0x2A {
        let end = scanBlockComment(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .comment))
        index = end

        continue
      }

      if (hashComments && unit == 0x23)
        || (dashComments && unit == 0x2D && index + 1 < length && source.character(at: index + 1) == 0x2D)
      {
        let end = lineEnd(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .comment))
        index = end

        continue
      }

      if unit == 0x22 || unit == 0x27 || unit == 0x60 {
        let end = scanQuoted(in: source, from: index, quote: unit, allowsEscape: true)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .string))
        index = end

        continue
      }

      if isDigit(unit), index == 0 || !isIdentifierPart(source.character(at: index - 1)) {
        let end = scanNumber(in: source, from: index)

        tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .number))
        index = end

        continue
      }

      if isIdentifierStart(unit) {
        let end = scanIdentifier(in: source, from: index)
        let word = source.substring(with: NSRange(location: index, length: end - index))

        if controlKeywords.contains(word) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .controlKeyword))
        } else if definitionKeywords.contains(word) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .keyword))
        } else if end < length, source.character(at: end) == 0x28 {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .function))
        } else if let first = word.first, first.isUppercase, word.contains(where: \.isLowercase) {
          tokens.append(CodeToken(range: NSRange(location: index, length: end - index), role: .type))
        }

        index = end

        continue
      }

      index += 1
    }

    return tokens
  }

  private static func lineEnd(in source: NSString, from start: Int) -> Int {
    let found = source.range(
      of: "\n", options: [], range: NSRange(location: start, length: source.length - start))

    return found.location == NSNotFound ? source.length : found.location
  }

  private static func scanBlockComment(in source: NSString, from start: Int) -> Int {
    let found = source.range(
      of: "*/", options: [], range: NSRange(location: start + 2, length: source.length - (start + 2)))

    return found.location == NSNotFound ? source.length : NSMaxRange(found)
  }

  private static func scanQuoted(in source: NSString, from start: Int, quote: unichar, allowsEscape: Bool) -> Int {
    let length = source.length
    var index = start + 1

    while index < length {
      let unit = source.character(at: index)

      if allowsEscape, unit == 0x5C, index + 1 < length {
        index += 2

        continue
      }

      index += 1

      if unit == quote { break }
    }

    return index
  }

  private static func scanNumber(in source: NSString, from start: Int) -> Int {
    let length = source.length
    var index = start

    while index < length {
      let unit = source.character(at: index)

      if isDigit(unit) || unit == 0x2E || unit == 0x5F || (unit >= 0x61 && unit <= 0x66)
        || (unit >= 0x41 && unit <= 0x46) || unit == 0x78 || unit == 0x58
      {
        index += 1
      } else {
        break
      }
    }

    return index
  }

  private static func scanIdentifier(in source: NSString, from start: Int) -> Int {
    let length = source.length
    var index = start + 1

    while index < length, isIdentifierPart(source.character(at: index)) { index += 1 }

    return index
  }

  private static func isWhitespace(_ unit: unichar) -> Bool {
    unit == 0x20 || unit == 0x09 || unit == 0x0A || unit == 0x0D
  }

  private static func isDigit(_ unit: unichar) -> Bool {
    unit >= 0x30 && unit <= 0x39
  }

  private static func isIdentifierStart(_ unit: unichar) -> Bool {
    (unit >= 0x41 && unit <= 0x5A) || (unit >= 0x61 && unit <= 0x7A) || unit == 0x5F
  }

  private static func isIdentifierPart(_ unit: unichar) -> Bool {
    isIdentifierStart(unit) || isDigit(unit)
  }
}
