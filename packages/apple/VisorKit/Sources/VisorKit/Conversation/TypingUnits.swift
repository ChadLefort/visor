import Foundation

/// A stretch of a streaming reply that types as one word, ending at `end`. It types a letter at a
/// time from `from`, everything before which shows with that first letter: the space and any list
/// marker, heading marks or code fence ahead of it. When `from` is `end`, it shows whole. Both are
/// UTF-16 offsets, as the web's are, so the two split a reply the same way.
public struct TypingUnit: Hashable, Sendable {
  public let from: Int
  public let end: Int

  public init(from: Int, end: Int) {
    self.from = from
    self.end = end
  }
}

public enum TypingProgress: String, Sendable, Decodable {
  case streaming
  case rested
  case ended
}

/// The web's `typing-units.ts` and the parts of `streaming-markdown.ts` and `stream-cursor.ts` it
/// needs, on UTF-16 offsets and the same regular expressions, so `typing.fixtures.json` holds both.
public enum TypingUnits {
  struct Fence: Sendable, Equatable {
    let marker: String
    let indent: Int
  }

  /// Where a streaming reply's cursor goes, as a character Markdown keeps as text. A private use
  /// character, so no reply has one of its own.
  public static let cursorMark = "\u{E000}"

  private static let wordy = Pattern(#"[\p{L}\p{N}]"#)
  private static let leadMarker = Pattern(#"^(?:[-*+]|[0-9]+[.)]|#{1,6}|>)\z"#)
  // Characters that mean something to Markdown inside a word. A word with any shows whole, so no
  // half of a link, code span, emphasis or character reference ever shows as its raw syntax.
  private static let markup = Pattern(#"[*_`\[\]~<>&\\|!]"#)
  private static let tableRow = Pattern(#"^\s*\|"#)
  private static let fence = Pattern(#"^(\s*)(`{3,}|~{3,})"#)
  static let tableDivider = Pattern(#"^(?=.*\|)\s*(?:\|\s*)?:?-+:?\s*(?:\|\s*(?:(?::-*:?|-+:?)\s*)?)*\z"#)
  private static let blockMarker = Pattern(#"^\s*([-*+]|[0-9]+[.)]|#{1,6}|>)\z"#)
  // A fence, a rule or underline, or a table's divider line stops being one with anything else on it.
  private static let structure = [
    Pattern(#"^\s*(`{3,}|~{3,})"#), Pattern(#"^\s*(-{2,}|={2,}|\*{3,}|_{3,})\s*\z"#), tableDivider,
  ]

  static func fenceAt(_ line: String) -> Fence? {
    guard let match = fence.first(in: line) else { return nil }

    let text = line as NSString

    return Fence(marker: text.substring(with: match.range(at: 2)), indent: match.range(at: 1).length)
  }

  static func closes(_ line: String, _ fence: Fence) -> Bool {
    guard let closer = fenceAt(line), trimmed(line) == closer.marker else { return false }

    return closer.marker.first == fence.marker.first
      && (closer.marker as NSString).length >= (fence.marker as NSString).length
      && closer.indent < fence.indent + 4
  }

  /// Where a streaming reply's settled head ends: at its last blank line outside a code fence that
  /// the next line starts at the margin after. The head stays the same as the reply grows.
  public static func settled(_ text: String) -> Int {
    var scan = SettledScan()

    return settled(text, resuming: &scan)
  }

  /// `text` has to start with what `scan` has read.
  public static func settled(_ text: String, resuming scan: inout SettledScan) -> Int {
    let whole = text as NSString
    let length = whole.length
    var lines = whole.substring(from: scan.read).components(separatedBy: "\n")
    let arriving = lines.removeLast()

    for line in lines { scan.read = scan.take(line, at: scan.read, of: length) }

    var last = scan

    _ = last.take(arriving, at: scan.read, of: length)

    return last.split
  }

  public struct SettledScan: Sendable {
    var read = 0
    var fence: Fence?
    var split = 0
    var blank: Int?

    public init() {}

    mutating func take(_ line: String, at offset: Int, of length: Int) -> Int {
      let end = offset + (line as NSString).length + 1

      if let open = fence {
        if closes(line, open) { fence = nil }
      } else if trimmed(line).isEmpty {
        // The last line is still arriving, so it only counts once its newline has.
        if end <= length { blank = end }
      } else {
        if let blank, !startsWithSpace(line) { split = blank }

        blank = nil
        fence = fenceAt(line)
      }

      return end
    }
  }

  public static func withCursor(_ text: String) -> String? {
    let scalars = text.unicodeScalars
    let end = scalars.lastIndex { !$0.properties.isWhitespace }.map(scalars.index(after:)) ?? text.startIndex
    let body = text[..<end]
    let trailing = text[end...]
    let line = String(body.utf8.lastIndex(of: 10).map { body[body.utf8.index(after: $0)...] } ?? body)

    if structure.contains(where: { $0.matches(line) }) { return nil }

    // After the space that makes `-` or `##` a list item or heading; otherwise after the last word.
    if !trailing.utf8.contains(10) && blockMarker.matches(line) { return text + cursorMark }

    return "\(body)\(cursorMark)\(trailing)"
  }

  public static func opensInline(_ line: String) -> Bool {
    guard line.utf8.contains(where: inline.contains) else { return false }

    if ticks.count(in: line) % 2 == 1 { return true }

    let plain = codeSpan.removing(from: line)

    if [strong, underlined, struck].contains(where: { $0.count(in: plain) % 2 == 1 }) { return true }

    let single = doubled.removing(from: plain)

    if emphasis.contains(where: { $0.opener.count(in: single) > $0.closer.count(in: single) }) { return true }

    let text = plain as NSString
    let opened = text.range(of: "[", options: .backwards).location
    let closed = text.range(of: "]", options: .backwards).location

    return (opened != NSNotFound && (closed == NSNotFound || opened > closed)) || openTarget.matches(plain)
  }

  private static let inline = Set("`*_~[]".utf8)
  private static let ticks = Pattern(#"`+"#)
  private static let codeSpan = Pattern(#"(`+)[^`]*?\1"#)
  private static let strong = Pattern(#"\*\*"#)
  private static let underlined = Pattern("__")
  private static let struck = Pattern("~~")
  private static let doubled = Pattern(#"\*\*|__"#)
  private static let openTarget = Pattern(#"\]\([^)]*\z"#)
  private static let token = Pattern(#"\S+"#)
  private static let visible = Pattern(#"\S"#)
  private static let leadingSpace = Pattern(#"^\s"#)
  private static let undecided = Pattern(#"^[\s|:-]*\z"#)

  private static let emphasis = ["*", "_"].map { mark in
    (
      opener: Pattern(#"(?:^|[\s(\[{])\"# + mark + #"(?=\S)"#),
      closer: Pattern(#"(?<=\S)\"# + mark + #"(?=\z|[\s.,;:!?)\]}])"#)
    )
  }

  struct Place: Sendable {
    var count = 0
    var start = 0
    var word: Int?
    var fence: Fence?
    var header: Int?
    var row = false
    var line = 0
    var read = 0
  }

  struct Typed: Sendable {
    let units: [TypingUnit]
    let place: Place
  }

  /// Given what it returned for a text this one starts with, it reads on from there, so each word is
  /// read once as a reply grows.
  static func units(_ text: String, _ progress: TypingProgress, after typed: Typed? = nil) -> Typed {
    let from = typed?.place ?? Place()
    var scan = Scan(
      text: text as NSString, progress: progress, units: Array(typed?.units.prefix(from.count) ?? []), place: from)
    let ended = progress == .ended
    let lines = scan.text.substring(from: from.line).components(separatedBy: "\n")
    var start = from.line

    for (index, content) in lines.enumerated() {
      let last = index == lines.count - 1
      let end = start + (content as NSString).length + (last ? 0 : 1)
      let line = Line(text: content, start: start, end: end, last: last, whole: !last || ended)
      let read = index == 0 ? from.read : 0

      if read == 0 { scan.keepPlace(line: start) }

      if !(read == 0 ? scan.line(line) : scan.words(line, from: read)) { break }

      start = end
    }

    if ended && scan.start < scan.text.length { scan.push(scan.text.length, whole: true) }

    return Typed(units: scan.units, place: scan.place)
  }

  struct Line {
    let text: String
    let start: Int
    let end: Int
    let last: Bool
    let whole: Bool
  }

  private struct Scan {
    let text: NSString
    let progress: TypingProgress
    var units: [TypingUnit]
    var place: Place
    var start: Int
    var word: Int?
    var fence: Fence?
    var header: Int?
    var row: Bool

    init(text: NSString, progress: TypingProgress, units: [TypingUnit], place: Place) {
      self.text = text
      self.progress = progress
      self.units = units
      self.place = place
      start = place.start
      word = place.word
      fence = place.fence
      header = place.header
      row = place.row
    }

    mutating func keepPlace(line: Int, read: Int = 0) {
      place = Place(
        count: units.count, start: start, word: word, fence: fence, header: header, row: row, line: line, read: read)
    }

    mutating func push(_ end: Int, whole: Bool) {
      let word = self.word ?? end

      units.append(TypingUnit(from: whole ? end : min(end, word + 1), end: end))
      start = end
      self.word = nil
    }

    mutating func line(_ line: Line) -> Bool {
      if let header {
        switch settle(header, line) {
        case .waiting: return false
        case .divider: return true
        case .text: break
        }
      }

      let inRow = row

      row = fence == nil && TypingUnits.tableRow.matches(line.text)

      if let fence { return code(fence, line) }

      fence = TypingUnits.fenceAt(line.text)

      if fence != nil { return true }

      if row && !inRow {
        header = line.end

        return true
      }

      return words(line)
    }

    mutating func words(_ line: Line, from read: Int = 0) -> Bool {
      let ns = line.text as NSString
      let tokens = TypingUnits.token.all(in: line.text, from: read).map(\.range)

      for (index, token) in tokens.enumerated() {
        let word = ns.substring(with: token)
        let at = line.start + token.location
        let final = index == tokens.count - 1

        if final && line.last && index > 0 { keepPlace(line: line.start, read: token.location) }

        if (index == 0 && read == 0 && TypingUnits.leadMarker.matches(word)) || !TypingUnits.wordy.matches(word) {
          continue
        }

        if self.word == nil { self.word = at }

        // The line's last word may still be arriving, until a line break or the end says it isn't. A
        // rest says so only for a plain word: half of a link or an entity would show as its syntax.
        let arriving = final && line.last && token.upperBound == ns.length

        if arriving && progress != .ended && (progress == .streaming || TypingUnits.markup.matches(word)) {
          return false
        }

        if TypingUnits.opensInline(ns.substring(to: token.upperBound)) { continue }

        let end = final ? line.start + ns.length + (line.last ? 0 : 1) : tokens[index + 1].location + line.start
        let first = self.word ?? at

        push(end, whole: TypingUnits.markup.matches(text.substring(with: NSRange(first..<(at + token.length)))))
      }

      return true
    }

    private mutating func code(_ fence: Fence, _ line: Line) -> Bool {
      if TypingUnits.closes(line.text, fence) {
        self.fence = nil

        return true
      }

      if !line.whole { return false }

      let blank = TypingUnits.trimmed(line.text).isEmpty

      if !blank, word == nil, let first = TypingUnits.visible.first(in: line.text) {
        word = line.start + first.range.location
      }

      push(line.end, whole: blank)

      return true
    }

    private enum Settled {
      case waiting
      case divider
      case text
    }

    private mutating func settle(_ header: Int, _ line: Line) -> Settled {
      if !line.whole && TypingUnits.undecided.matches(line.text) { return .waiting }

      let divider = TypingUnits.tableDivider.matches(line.text)

      push(divider ? line.end : header, whole: true)
      self.header = nil

      return divider ? .divider : .text
    }
  }

  static func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  private static func startsWithSpace(_ text: String) -> Bool { leadingSpace.matches(text) }
}

/// A regular expression the web's TypeScript also uses, matched on UTF-16 as JavaScript matches.
struct Pattern: @unchecked Sendable {
  private let expression: NSRegularExpression?

  init(_ pattern: String) {
    expression = try? NSRegularExpression(pattern: pattern)
    assert(expression != nil, "\(pattern) doesn't compile")
  }

  func all(in text: String, from start: Int = 0) -> [NSTextCheckingResult] {
    expression?.matches(in: text, range: NSRange(start..<(text as NSString).length)) ?? []
  }

  func first(in text: String) -> NSTextCheckingResult? {
    expression?.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length))
  }

  func matches(_ text: String) -> Bool { first(in: text) != nil }
  func count(in text: String) -> Int { all(in: text).count }

  func removing(from text: String) -> String {
    expression?.stringByReplacingMatches(
      in: text, range: NSRange(location: 0, length: (text as NSString).length), withTemplate: "") ?? text
  }
}
