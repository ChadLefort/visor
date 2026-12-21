import Foundation

public struct MentionRules: Decodable, Sendable, Equatable {
  public let workflowPrefix: String
  public let councilPrefix: String
  public let agentPrefix: String
  public let newAgent: String

  public static var shared: MentionRules { Contract.shared.mentionRules }
}

public struct FileMention: Codable, Sendable, Hashable {
  public let folder: String
  public let path: String

  public init(folder: String, path: String) {
    self.folder = folder
    self.path = path
  }
}

public struct MentionQuery: Equatable, Sendable {
  public let from: Int
  public let to: Int
  public let query: String

  public init(from: Int, to: Int, query: String) {
    self.from = from
    self.to = to
    self.query = query
  }

  public static func find(in text: String, selectionStart: Int, selectionEnd: Int? = nil) -> MentionQuery? {
    let end = selectionEnd ?? selectionStart
    let source = text as NSString

    guard selectionStart == end, selectionStart >= 0, selectionStart <= source.length else { return nil }

    var index = selectionStart

    while index > 0 {
      let codeUnit = source.character(at: index - 1)

      if codeUnit == 0x40 {
        let atIndex = index - 1

        guard startsMention(in: source, at: atIndex) else { return nil }

        let queryLength = selectionStart - index

        guard queryLength <= 300 else { return nil }

        let query = source.substring(with: NSRange(location: index, length: queryLength))

        return MentionQuery(from: atIndex, to: selectionStart, query: query)
      }

      if isStop(codeUnit) { return nil }

      index -= 1
    }

    return nil
  }

  public static func replace(in text: String, query: MentionQuery, with insert: String) -> (text: String, cursor: Int) {
    let source = text as NSString
    let clampedFrom = min(max(query.from, 0), source.length)
    let clampedTo = min(max(query.to, clampedFrom), source.length)
    let next = source.substring(to: clampedFrom) + insert + source.substring(from: clampedTo)

    return (next, clampedFrom + (insert as NSString).length)
  }

  public static func squash(_ text: String) -> String {
    String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })
  }

  public static func rankFiles(query: String, paths: [String]) -> [String] {
    paths.enumerated().compactMap { index, path -> (rank: Int, index: Int, path: String)? in
      guard let rank = fileRank(query: query, path: path) else { return nil }

      return (rank, index, path)
    }
    .sorted { lhs, rhs in lhs.rank != rhs.rank ? lhs.rank < rhs.rank : lhs.index < rhs.index }
    .map(\.path)
  }

  public static func mentionedFiles(in text: String, from attached: [FileMention]) -> [FileMention] {
    guard !attached.isEmpty, text.contains("@") else { return [] }

    let masked = maskCode(in: text) as NSString
    let sortedPaths = attached.map(\.path).sorted { $0.utf16.count > $1.utf16.count }
    var matched: Set<String> = []
    var searchStart = 0

    while searchStart < masked.length {
      let found = masked.range(
        of: "@", options: [], range: NSRange(location: searchStart, length: masked.length - searchStart))

      guard found.location != NSNotFound else { break }

      if startsMention(in: masked, at: found.location) {
        let tokenStart = found.location + 1

        if let path = sortedPaths.first(where: { matchesFile($0, in: masked, at: tokenStart) }) {
          matched.insert(path)
        }
      }

      searchStart = found.location + 1
    }

    return attached.filter { matched.contains($0.path) }
  }

  public static func findTokenRanges(in text: String, knownTokens: Set<String>) -> [NSRange] {
    guard !knownTokens.isEmpty, text.contains("@") else { return [] }

    let masked = maskCode(in: text) as NSString
    let sorted = knownTokens.sorted { $0.utf16.count > $1.utf16.count }
    var ranges: [NSRange] = []
    var searchStart = 0

    while searchStart < masked.length {
      let found = masked.range(
        of: "@", options: [], range: NSRange(location: searchStart, length: masked.length - searchStart))

      guard found.location != NSNotFound else { break }

      let at = found.location

      if startsMention(in: masked, at: at),
        let token = sorted.first(where: { matchesFile($0, in: masked, at: at + 1) })
      {
        let range = NSRange(location: at, length: (token as NSString).length + 1)

        ranges.append(range)
        searchStart = NSMaxRange(range)
      } else {
        searchStart = at + 1
      }
    }

    return ranges
  }

  private static func startsMention(in source: NSString, at index: Int) -> Bool {
    guard index > 0 else { return true }

    let previous = source.character(at: index - 1)

    if previous == 0x28 || previous == 0x5B || previous == 0x7B { return true }

    return UnicodeScalar(previous).map { CharacterSet.whitespacesAndNewlines.contains($0) } ?? false
  }

  private static func isStop(_ unit: unichar) -> Bool {
    if unit == 0x40 { return true }

    return UnicodeScalar(unit).map { CharacterSet.whitespacesAndNewlines.contains($0) } ?? false
  }

  private static func matchesFile(_ path: String, in source: NSString, at index: Int) -> Bool {
    let length = (path as NSString).length

    guard index + length <= source.length else { return false }

    guard source.substring(with: NSRange(location: index, length: length)) == path else { return false }

    guard index + length < source.length else { return true }

    let after = source.character(at: index + length)

    return after == 0x20 || after == 0x09 || after == 0x0A || after == 0x0D
      || [0x2E, 0x2C, 0x3B, 0x3A, 0x21, 0x3F, 0x29, 0x5D, 0x7D].contains(after)
  }

  private static func fileRank(query: String, path: String) -> Int? {
    let wanted = query.lowercased()
    let text = path.lowercased()
    let name = text.split(separator: "/").last.map(String.init) ?? text

    if wanted.isEmpty || name == wanted || text == wanted { return 0 }

    if name.hasPrefix(wanted) || text.hasPrefix(wanted) { return 1 }

    if text.split(separator: "/").contains(where: { $0.hasPrefix(wanted) }) { return 2 }

    if text.contains(wanted) { return 3 }

    var index = wanted.startIndex

    for character in text where index < wanted.endIndex && character == wanted[index] {
      index = wanted.index(after: index)
    }

    return index == wanted.endIndex ? 4 : nil
  }

  private static func maskCode(in text: String) -> String {
    guard text.contains("`") else { return text }

    let regex = /```[\s\S]*?(?:```|$)|`[^`\n]*`/

    return text.replacing(regex) { match in String(repeating: " ", count: match.0.utf16.count) }
  }
}
