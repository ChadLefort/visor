import Foundation

public struct MarkdownLiveDocument: Equatable, Sendable {
  public struct Heading: Equatable, Sendable {
    public let level: Int
    public let lineRange: NSRange
    public let markerRange: NSRange
    public let contentRange: NSRange
  }

  public struct CodeFence: Equatable, Sendable {
    public let blockRange: NSRange
    public let lineRanges: [NSRange]
    public let openMarker: NSRange
    public let infoRange: NSRange?
    public let closeMarker: NSRange?
    public let language: String?
    public let bodyRange: NSRange
  }

  public struct Quote: Equatable, Sendable {
    public let lineRange: NSRange
    public let markerRange: NSRange
    public let contentRange: NSRange
  }

  public struct ListItem: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
      case bullet(charRange: NSRange)
      case ordered
      case task(checked: Bool, boxRange: NSRange, contentRange: NSRange)
    }

    public let lineRange: NSRange
    public let markerRange: NSRange
    public let kind: Kind
  }

  public struct InlineSpan: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
      case bold
      case italic
      case boldItalic
      case strikethrough
      case code
    }

    public let kind: Kind
    public let fullRange: NSRange
    public let openMark: NSRange
    public let contentRange: NSRange
    public let closeMark: NSRange
  }

  public struct LinkSpan: Equatable, Sendable {
    public let fullRange: NSRange
    public let openBracket: NSRange
    public let labelRange: NSRange
    public let closeAndURL: NSRange
  }

  public let headings: [Heading]
  public let codeFences: [CodeFence]
  public let quotes: [Quote]
  public let listItems: [ListItem]
  public let inlineSpans: [InlineSpan]
  public let links: [LinkSpan]
  public let bareURLs: [NSRange]

  public static func inside(_ selection: NSRange, range: NSRange) -> Bool {
    selection.location < NSMaxRange(range) && NSMaxRange(selection) > range.location
  }

  public static func touching(_ selection: NSRange, range: NSRange) -> Bool {
    selection.location <= NSMaxRange(range) && NSMaxRange(selection) >= range.location
  }

  public static func parse(_ text: String) -> MarkdownLiveDocument {
    var parser = LiveParser(text)

    parser.parse()

    return parser.build()
  }
}

private struct LiveParser {
  private let text: String
  private let source: NSString
  private var headings: [MarkdownLiveDocument.Heading] = []
  private var codeFences: [MarkdownLiveDocument.CodeFence] = []
  private var quotes: [MarkdownLiveDocument.Quote] = []
  private var listItems: [MarkdownLiveDocument.ListItem] = []
  private var inlineSpans: [MarkdownLiveDocument.InlineSpan] = []
  private var links: [MarkdownLiveDocument.LinkSpan] = []
  private var bareURLs: [NSRange] = []

  init(_ text: String) {
    self.text = text
    source = text as NSString
  }

  mutating func parse() {
    let lines = lineRanges()
    var index = 0

    while index < lines.count {
      let lineRange = lines[index]
      let raw = source.substring(with: lineRange)

      if let fence = TypingUnits.fenceAt(raw) {
        index = parseCodeFence(startingAt: index, lines: lines, fence: fence)

        continue
      }

      if !parseHeading(raw, lineRange: lineRange),
        !parseQuote(raw, lineRange: lineRange),
        !parseListItem(raw, lineRange: lineRange)
      {
        parseInline(in: lineRange)
      }

      index += 1
    }
  }

  func build() -> MarkdownLiveDocument {
    MarkdownLiveDocument(
      headings: headings, codeFences: codeFences, quotes: quotes, listItems: listItems,
      inlineSpans: inlineSpans, links: links, bareURLs: bareURLs)
  }

  private func lineRanges() -> [NSRange] {
    guard source.length > 0 else { return [] }

    var result: [NSRange] = []
    var start = 0

    while start <= source.length {
      let found = source.range(
        of: "\n", options: [], range: NSRange(location: start, length: source.length - start))

      if found.location == NSNotFound {
        result.append(NSRange(location: start, length: source.length - start))

        break
      }

      result.append(NSRange(location: start, length: found.location - start))
      start = NSMaxRange(found)

      if start == source.length {
        result.append(NSRange(location: start, length: 0))

        break
      }
    }

    return result
  }

  private mutating func parseCodeFence(startingAt startIndex: Int, lines: [NSRange], fence: TypingUnits.Fence) -> Int {
    let openLine = lines[startIndex]
    let openRaw = source.substring(with: openLine)
    let leadingSpaces = openRaw.prefix { $0 == " " || $0 == "\t" }.utf16.count
    let markerLength = fence.marker.utf16.count
    let openMarker = NSRange(location: openLine.location + leadingSpaces, length: markerLength)
    let afterMarker = NSMaxRange(openMarker)
    let infoLength = NSMaxRange(openLine) - afterMarker
    let rawInfo = infoLength > 0 ? source.substring(with: NSRange(location: afterMarker, length: infoLength)) : ""
    let trimmedInfo = rawInfo.trimmingCharacters(in: .whitespaces)
    let infoRange = infoLength > 0 && !trimmedInfo.isEmpty ? NSRange(location: afterMarker, length: infoLength) : nil
    let language = trimmedInfo.split(whereSeparator: \.isWhitespace).first.map(String.init)

    var blockLines = [openLine]
    var closeMarker: NSRange?
    var endIndex = startIndex + 1

    while endIndex < lines.count {
      let range = lines[endIndex]
      let line = source.substring(with: range)

      blockLines.append(range)

      if TypingUnits.closes(line, fence) {
        let closeLead = line.prefix { $0 == " " || $0 == "\t" }.utf16.count
        let trimmedClose = line.trimmingCharacters(in: .whitespaces)

        closeMarker = NSRange(location: range.location + closeLead, length: trimmedClose.utf16.count)
        endIndex += 1

        break
      }

      endIndex += 1
    }

    let lastLine = blockLines.last ?? openLine
    let blockRange = NSRange(location: openLine.location, length: NSMaxRange(lastLine) - openLine.location)
    let bodyStart = min(NSMaxRange(openLine) + 1, NSMaxRange(blockRange))
    let bodyEnd = closeMarker.map { max(bodyStart, $0.location - 1) } ?? NSMaxRange(blockRange)
    let bodyRange = NSRange(location: bodyStart, length: max(0, bodyEnd - bodyStart))

    codeFences.append(
      MarkdownLiveDocument.CodeFence(
        blockRange: blockRange, lineRanges: blockLines, openMarker: openMarker, infoRange: infoRange,
        closeMarker: closeMarker, language: language, bodyRange: bodyRange))

    return endIndex
  }

  private mutating func parseHeading(_ raw: String, lineRange: NSRange) -> Bool {
    guard let match = raw.firstMatch(of: /^(\s{0,3})(#{1,6})(\s+)(.+)$/) else { return false }

    let leadLength = String(match.1).utf16.count
    let hashLength = String(match.2).utf16.count
    let spaceLength = String(match.3).utf16.count
    let markerRange = NSRange(location: lineRange.location + leadLength, length: hashLength + spaceLength)
    let contentStart = NSMaxRange(markerRange)
    let contentRange = NSRange(location: contentStart, length: max(0, NSMaxRange(lineRange) - contentStart))

    headings.append(
      MarkdownLiveDocument.Heading(
        level: hashLength, lineRange: lineRange, markerRange: markerRange, contentRange: contentRange))
    parseInline(in: contentRange)

    return true
  }

  private mutating func parseQuote(_ raw: String, lineRange: NSRange) -> Bool {
    guard let match = raw.firstMatch(of: /^(\s{0,3}> ?)/) else { return false }

    let markerLength = String(match.1).utf16.count
    let markerRange = NSRange(location: lineRange.location, length: markerLength)
    let contentStart = NSMaxRange(markerRange)
    let contentRange = NSRange(location: contentStart, length: max(0, NSMaxRange(lineRange) - contentStart))

    quotes.append(
      MarkdownLiveDocument.Quote(lineRange: lineRange, markerRange: markerRange, contentRange: contentRange))
    parseInline(in: contentRange)

    return true
  }

  private mutating func parseListItem(_ raw: String, lineRange: NSRange) -> Bool {
    if let match = raw.firstMatch(of: /^(\s*)([-*+])(\s+\[([ xX])\])(\s+)/) {
      let indentLength = String(match.1).utf16.count
      let bulletStart = lineRange.location + indentLength
      let markerLength = String(match.2).utf16.count + String(match.3).utf16.count
      let markerRange = NSRange(location: bulletStart, length: markerLength)
      let contentStart = bulletStart + markerLength + String(match.5).utf16.count
      let contentRange = NSRange(location: contentStart, length: max(0, NSMaxRange(lineRange) - contentStart))
      let checked = match.4 != " "

      listItems.append(
        MarkdownLiveDocument.ListItem(
          lineRange: lineRange, markerRange: markerRange,
          kind: .task(checked: checked, boxRange: markerRange, contentRange: contentRange)))
      parseInline(in: contentRange)

      return true
    }

    if let match = raw.firstMatch(of: /^(\s*)([-*+])\s+/) {
      let indentLength = String(match.1).utf16.count
      let charRange = NSRange(location: lineRange.location + indentLength, length: 1)
      let contentStart = lineRange.location + String(match.0).utf16.count
      let contentRange = NSRange(location: contentStart, length: max(0, NSMaxRange(lineRange) - contentStart))

      listItems.append(
        MarkdownLiveDocument.ListItem(
          lineRange: lineRange, markerRange: charRange, kind: .bullet(charRange: charRange)))
      parseInline(in: contentRange)

      return true
    }

    if let match = raw.firstMatch(of: /^(\s*)(\d{1,9}[.)])\s+/) {
      let indentLength = String(match.1).utf16.count
      let markerLength = String(match.2).utf16.count
      let markerRange = NSRange(location: lineRange.location + indentLength, length: markerLength)
      let contentStart = lineRange.location + String(match.0).utf16.count
      let contentRange = NSRange(location: contentStart, length: max(0, NSMaxRange(lineRange) - contentStart))

      listItems.append(
        MarkdownLiveDocument.ListItem(lineRange: lineRange, markerRange: markerRange, kind: .ordered))
      parseInline(in: contentRange)

      return true
    }

    return false
  }

  private mutating func parseInline(in range: NSRange) {
    guard range.length > 0 else { return }

    let end = NSMaxRange(range)
    var index = range.location

    while index < end {
      let unit = source.character(at: index)

      if unit == 0x5C, index + 1 < end {
        index += 2

        continue
      }

      if unit == 0x60, let next = parseInlineCode(from: index, end: end) {
        index = next

        continue
      }

      if unit == 0x5B, let next = parseLink(from: index, end: end) {
        index = next

        continue
      }

      if unit == 0x68 || unit == 0x48, let next = parseBareURL(from: index, end: end) {
        index = next

        continue
      }

      if unit == 0x2A || unit == 0x5F || unit == 0x7E, let next = parseDelimited(from: index, end: end) {
        index = next

        continue
      }

      index += 1
    }
  }

  private mutating func parseInlineCode(from start: Int, end: Int) -> Int? {
    var tickCount = 0

    while start + tickCount < end, source.character(at: start + tickCount) == 0x60 {
      tickCount += 1
    }

    var search = start + tickCount

    while search < end {
      if source.character(at: search) == 0x60 {
        var run = 0

        while search + run < end, source.character(at: search + run) == 0x60 {
          run += 1
        }

        if run == tickCount {
          let openMark = NSRange(location: start, length: tickCount)
          let content = NSRange(location: start + tickCount, length: search - (start + tickCount))
          let closeMark = NSRange(location: search, length: tickCount)
          let full = NSRange(location: start, length: (search + tickCount) - start)

          if content.length > 0 {
            inlineSpans.append(
              MarkdownLiveDocument.InlineSpan(
                kind: .code, fullRange: full, openMark: openMark, contentRange: content, closeMark: closeMark))
          }

          return search + tickCount
        }

        search += run
      } else {
        search += 1
      }
    }

    return nil
  }

  private mutating func parseLink(from start: Int, end: Int) -> Int? {
    if start > 0, source.character(at: start - 1) == 0x21 { return nil }

    var index = start + 1

    while index < end {
      let unit = source.character(at: index)

      if unit == 0x5C {
        index += 2

        continue
      }

      if unit == 0x5D { break }

      index += 1
    }

    guard index < end, source.character(at: index) == 0x5D, index + 1 < end,
      source.character(at: index + 1) == 0x28
    else { return nil }

    let closeBracket = index
    var depth = 0
    var urlEnd = closeBracket + 2

    while urlEnd < end {
      let unit = source.character(at: urlEnd)

      if unit == 0x20 || unit == 0x09 { return nil }

      if unit == 0x28 {
        depth += 1
      } else if unit == 0x29 {
        if depth == 0 { break }

        depth -= 1
      }

      urlEnd += 1
    }

    guard urlEnd < end, source.character(at: urlEnd) == 0x29, closeBracket > start + 1,
      urlEnd > closeBracket + 2
    else { return nil }

    let full = NSRange(location: start, length: urlEnd + 1 - start)
    let openBracket = NSRange(location: start, length: 1)
    let label = NSRange(location: start + 1, length: closeBracket - (start + 1))
    let closeAndURL = NSRange(location: closeBracket, length: urlEnd + 1 - closeBracket)

    links.append(
      MarkdownLiveDocument.LinkSpan(
        fullRange: full, openBracket: openBracket, labelRange: label, closeAndURL: closeAndURL))
    parseInline(in: label)

    return urlEnd + 1
  }

  private mutating func parseBareURL(from start: Int, end: Int) -> Int? {
    let remaining = end - start

    guard remaining >= 8 else { return nil }

    let prefix = source.substring(with: NSRange(location: start, length: min(8, remaining))).lowercased()

    guard prefix.hasPrefix("https://") || prefix.hasPrefix("http://") else { return nil }

    if start > 0, isWordUnit(source.character(at: start - 1)) { return nil }

    var cursor = start

    while cursor < end {
      let unit = source.character(at: cursor)

      if unit == 0x20 || unit == 0x09 || unit == 0x3C || unit == 0x3E || unit == 0x22 || unit == 0x27 {
        break
      }

      cursor += 1
    }

    while cursor > start, [0x2E, 0x2C, 0x3B, 0x3A, 0x21, 0x3F, 0x29, 0x5D].contains(source.character(at: cursor - 1)) {
      cursor -= 1
    }

    let length = cursor - start

    guard length > 8 else { return nil }

    bareURLs.append(NSRange(location: start, length: length))

    return cursor
  }

  private mutating func parseDelimited(from start: Int, end: Int) -> Int? {
    let unit = source.character(at: start)

    if unit == 0x7E {
      guard start + 1 < end, source.character(at: start + 1) == 0x7E else { return nil }

      return parseSymmetric(from: start, end: end, unit: unit, count: 2, kind: .strikethrough)
    }

    if unit == 0x5F, start > 0, isWordUnit(source.character(at: start - 1)) { return nil }

    if start + 2 < end, source.character(at: start + 1) == unit, source.character(at: start + 2) == unit,
      let next = parseSymmetric(from: start, end: end, unit: unit, count: 3, kind: .boldItalic)
    {
      return next
    }

    if start + 1 < end, source.character(at: start + 1) == unit,
      let next = parseSymmetric(from: start, end: end, unit: unit, count: 2, kind: .bold)
    {
      return next
    }

    return parseSymmetric(from: start, end: end, unit: unit, count: 1, kind: .italic)
  }

  private mutating func parseSymmetric(
    from start: Int, end: Int, unit: unichar, count: Int, kind: MarkdownLiveDocument.InlineSpan.Kind
  ) -> Int? {
    let contentStart = start + count

    guard contentStart < end, !isSpaceUnit(source.character(at: contentStart)) else { return nil }

    var search = contentStart

    while search + count <= end {
      let current = source.character(at: search)

      if current == 0x5C {
        search += 2

        continue
      }

      if current == 0x60 {
        search = skipInlineCode(from: search, end: end)

        continue
      }

      if matchesRepeat(unit, count: count, at: search, end: end),
        search > contentStart,
        !isSpaceUnit(source.character(at: search - 1)),
        unit != 0x5F || search + count == end || !isWordUnit(source.character(at: search + count))
      {
        let openMark = NSRange(location: start, length: count)
        let content = NSRange(location: contentStart, length: search - contentStart)
        let closeMark = NSRange(location: search, length: count)
        let full = NSRange(location: start, length: search + count - start)

        inlineSpans.append(
          MarkdownLiveDocument.InlineSpan(
            kind: kind, fullRange: full, openMark: openMark, contentRange: content, closeMark: closeMark))
        parseInline(in: content)

        return search + count
      }

      search += 1
    }

    return nil
  }

  private func matchesRepeat(_ unit: unichar, count: Int, at index: Int, end: Int) -> Bool {
    guard index + count <= end else { return false }

    for offset in 0..<count where source.character(at: index + offset) != unit {
      return false
    }

    if index + count < end, source.character(at: index + count) == unit { return false }

    return true
  }

  private func skipInlineCode(from start: Int, end: Int) -> Int {
    var ticks = 0

    while start + ticks < end, source.character(at: start + ticks) == 0x60 { ticks += 1 }

    var search = start + ticks

    while search < end {
      if source.character(at: search) == 0x60 {
        var run = 0

        while search + run < end, source.character(at: search + run) == 0x60 { run += 1 }

        if run == ticks { return search + run }

        search += run
      } else {
        search += 1
      }
    }

    return start + ticks
  }

  private func isSpaceUnit(_ unit: unichar) -> Bool {
    unit == 0x20 || unit == 0x09 || unit == 0x0A || unit == 0x0D
  }

  private func isWordUnit(_ unit: unichar) -> Bool {
    UnicodeScalar(unit).map { CharacterSet.alphanumerics.contains($0) || $0 == "_" } ?? false
  }
}
