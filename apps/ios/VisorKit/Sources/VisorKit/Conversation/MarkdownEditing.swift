import Foundation

public struct MarkdownEdit: Equatable, Sendable {
  public var text: String
  public var start: Int
  public var end: Int

  public init(text: String, start: Int, end: Int) {
    self.text = text
    self.start = start
    self.end = end
  }
}

public enum MarkdownFormatAction: String, CaseIterable, Sendable {
  case heading, bold, italic, strike, code, link, bullets, numbers, tasks, quote, codeBlock

  public var keyAction: String? {
    switch self {
    case .bold: "edit.bold"
    case .italic: "edit.italic"
    case .code: "edit.code"
    case .link: "edit.link"
    default: nil
    }
  }

  public var title: String {
    switch self {
    case .heading: "Heading"
    case .bold: "Bold"
    case .italic: "Italic"
    case .strike: "Strikethrough"
    case .code: "Inline code"
    case .link: "Link"
    case .bullets: "Bulleted list"
    case .numbers: "Numbered list"
    case .tasks: "Checklist"
    case .quote: "Quote"
    case .codeBlock: "Code block"
    }
  }

  public func apply(to edit: MarkdownEdit) -> MarkdownEdit {
    switch self {
    case .heading: MarkdownEditing.prefixLines(edit, prefix: "## ")
    case .bold: MarkdownEditing.wrapSelection(edit, before: "**")
    case .italic: MarkdownEditing.wrapSelection(edit, before: "_")
    case .strike: MarkdownEditing.wrapSelection(edit, before: "~~")
    case .code: MarkdownEditing.wrapSelection(edit, before: "`", after: "`", placeholder: "code")
    case .link: MarkdownEditing.wrapSelection(edit, before: "[", after: "](https://)", placeholder: "link text")
    case .bullets: MarkdownEditing.prefixLines(edit, prefix: "- ")
    case .numbers: MarkdownEditing.prefixLines(edit) { "\($0 + 1). " }
    case .tasks: MarkdownEditing.prefixLines(edit, prefix: "- [ ] ")
    case .quote: MarkdownEditing.prefixLines(edit, prefix: "> ")
    case .codeBlock: MarkdownEditing.wrapSelection(edit, before: "```\n", after: "\n```", placeholder: "code")
    }
  }
}

public enum MarkdownEditing {
  public static func acceptsLengthChange(oldLength: Int, newLength: Int, limit: Int) -> Bool {
    newLength <= limit || newLength <= oldLength
  }

  public static func wrapSelection(
    _ edit: MarkdownEdit, before: String, after: String? = nil, placeholder: String = "text"
  ) -> MarkdownEdit {
    let close = after ?? before
    let source = edit.text as NSString
    let length = source.length
    let start = min(max(edit.start, 0), length)
    let end = min(max(edit.end, start), length)
    let beforeLength = (before as NSString).length
    let closeLength = (close as NSString).length
    let selected = source.substring(with: NSRange(location: start, length: end - start))

    if !selected.isEmpty, start >= beforeLength, end + closeLength <= length,
      source.substring(with: NSRange(location: start - beforeLength, length: beforeLength)) == before,
      source.substring(with: NSRange(location: end, length: closeLength)) == close
    {
      let head = source.substring(to: start - beforeLength)
      let tail = source.substring(from: end + closeLength)

      return MarkdownEdit(text: head + selected + tail, start: start - beforeLength, end: end - beforeLength)
    }

    let inner = selected.isEmpty ? placeholder : selected
    let innerLength = (inner as NSString).length
    let head = source.substring(to: start)
    let tail = source.substring(from: end)

    return MarkdownEdit(
      text: head + before + inner + close + tail, start: start + beforeLength,
      end: start + beforeLength + innerLength)
  }

  public static func prefixLines(_ edit: MarkdownEdit, prefix: String) -> MarkdownEdit {
    prefixLines(edit) { _ in prefix }
  }

  public static func prefixLines(_ edit: MarkdownEdit, prefix: (Int) -> String) -> MarkdownEdit {
    let source = edit.text as NSString
    let length = source.length
    let start = min(max(edit.start, 0), length)
    let end = min(max(edit.end, start), length)
    let first = lineStart(in: source, at: start)
    let last = lineEnd(in: source, at: end)
    let slice = source.substring(with: NSRange(location: first, length: last - first))
    let lines = slice.components(separatedBy: "\n")
    let remove = lines.enumerated().allSatisfy { $0.element.hasPrefix(prefix($0.offset)) }
    let next = lines.enumerated().map { index, line in
      let marker = prefix(index)

      return remove ? String(line.dropFirst(marker.count)) : marker + line
    }
    .joined(separator: "\n")
    let nextLength = (next as NSString).length

    return MarkdownEdit(
      text: source.substring(to: first) + next + source.substring(from: last),
      start: first, end: first + nextLength)
  }

  public static func wrapBacktick(_ edit: MarkdownEdit) -> MarkdownEdit? {
    let source = edit.text as NSString
    let length = source.length
    let start = min(max(edit.start, 0), length)
    let end = min(max(edit.end, start), length)

    guard start < end else { return nil }

    let head = source.substring(to: start)
    let selected = source.substring(with: NSRange(location: start, length: end - start))
    let tail = source.substring(from: end)

    return MarkdownEdit(text: head + "`" + selected + "`" + tail, start: start + 1, end: end + 1)
  }

  public static func continueMarkupOnNewline(_ edit: MarkdownEdit) -> MarkdownEdit? {
    let source = edit.text as NSString
    let length = source.length
    let start = min(max(edit.start, 0), length)
    let end = min(max(edit.end, start), length)

    guard start == end, !isInsideCodeFence(edit.text, offset: start) else { return nil }

    let lineFrom = lineStart(in: source, at: start)
    let lineTo = lineEnd(in: source, at: start)
    let line = source.substring(with: NSRange(location: lineFrom, length: lineTo - lineFrom))
    let beforeCaret = source.substring(with: NSRange(location: lineFrom, length: start - lineFrom))

    if let cleared = clearEmptyLine(line, lineFrom: lineFrom, lineTo: lineTo, source: source) {
      return cleared
    }

    guard let continuation = nextLinePrefix(for: line, beforeCaret: beforeCaret) else { return nil }

    let insert = "\n" + continuation
    let nextText = source.substring(to: start) + insert + source.substring(from: end)
    let cursor = start + (insert as NSString).length

    return MarkdownEdit(text: nextText, start: cursor, end: cursor)
  }

  public static func deleteMarkupBackward(_ edit: MarkdownEdit) -> MarkdownEdit? {
    let source = edit.text as NSString
    let length = source.length
    let start = min(max(edit.start, 0), length)
    let end = min(max(edit.end, start), length)

    guard start == end, !isInsideCodeFence(edit.text, offset: start) else { return nil }

    let lineFrom = lineStart(in: source, at: start)
    let lineTo = lineEnd(in: source, at: start)
    let line = source.substring(with: NSRange(location: lineFrom, length: lineTo - lineFrom))
    let prefixLength = start - lineFrom

    guard prefixLength > 0 else { return nil }

    let before = source.substring(with: NSRange(location: lineFrom, length: prefixLength))

    guard let match = emptyPrefixMatch(before, fullLine: line) else { return nil }

    let removeTo = lineFrom + match
    let nextText = source.substring(to: lineFrom) + source.substring(from: removeTo)

    return MarkdownEdit(text: nextText, start: lineFrom, end: lineFrom)
  }

  private static func clearEmptyLine(
    _ line: String, lineFrom: Int, lineTo: Int, source: NSString
  ) -> MarkdownEdit? {
    if line.wholeMatch(of: /^\s*>\s*$/) != nil {
      return MarkdownEdit(
        text: source.substring(to: lineFrom) + source.substring(from: lineTo), start: lineFrom, end: lineFrom)
    }

    if line.wholeMatch(of: /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s+\[[ xX]\])?\s*$/) != nil {
      return MarkdownEdit(
        text: source.substring(to: lineFrom) + source.substring(from: lineTo), start: lineFrom, end: lineFrom)
    }

    return nil
  }

  private static func nextLinePrefix(for line: String, beforeCaret: String) -> String? {
    if let match = line.firstMatch(of: /^(\s*(?:>\s*)+)/), !beforeCaret.trimmingCharacters(in: .whitespaces).isEmpty {
      let lead = String(match.1)
      let normalized = lead.hasSuffix(" ") ? lead : lead + " "

      return beforeCaret.count >= lead.count ? normalized : nil
    }

    if let match = line.firstMatch(of: /^(\s*)([-*+])\s+\[[ xX]\]\s+/) {
      let markerLength = String(match.0).utf16.count

      return beforeCaret.utf16.count >= markerLength ? "\(match.1)\(match.2) [ ] " : nil
    }

    if let match = line.firstMatch(of: /^(\s*)([-*+])\s+/) {
      let markerLength = String(match.0).utf16.count

      return beforeCaret.utf16.count >= markerLength ? "\(match.1)\(match.2) " : nil
    }

    if let match = line.firstMatch(of: /^(\s*)(\d{1,9})([.)])\s+/), let number = Int(match.2) {
      let markerLength = String(match.0).utf16.count

      return beforeCaret.utf16.count >= markerLength ? "\(match.1)\(number + 1)\(match.3) " : nil
    }

    return nil
  }

  private static func emptyPrefixMatch(_ before: String, fullLine: String) -> Int? {
    let patterns: [Regex<Substring>] = [
      /^\s*[-*+]\s+\[[ xX]\]\s$/,
      /^\s*[-*+]\s$/,
      /^\s*\d{1,9}[.)]\s$/,
      /^\s*>\s?$/,
    ]

    for pattern in patterns where before.wholeMatch(of: pattern) != nil {
      if fullLine == before || before.hasSuffix(" ") || before.hasSuffix(">") {
        return (before as NSString).length
      }
    }

    return nil
  }

  private static func isInsideCodeFence(_ text: String, offset: Int) -> Bool {
    let source = text as NSString
    var index = 0
    var openFence: TypingUnits.Fence?

    while index < source.length {
      let lineRange = source.lineRange(for: NSRange(location: index, length: 0))
      let raw = source.substring(with: lineRange)
      let trimmed = raw.hasSuffix("\n") ? String(raw.dropLast()) : raw
      let lineEndOffset = NSMaxRange(lineRange)

      if let fence = openFence {
        if offset <= lineEndOffset { return true }

        if TypingUnits.closes(trimmed, fence) { openFence = nil }
      } else if let fence = TypingUnits.fenceAt(trimmed) {
        if offset < lineEndOffset { return false }

        openFence = fence
      } else if offset < lineEndOffset {
        return false
      }

      index = lineEndOffset
    }

    return openFence != nil
  }

  private static func lineStart(in source: NSString, at index: Int) -> Int {
    guard index > 0 else { return 0 }

    let found = source.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: index))

    return found.location == NSNotFound ? 0 : NSMaxRange(found)
  }

  private static func lineEnd(in source: NSString, at index: Int) -> Int {
    guard index < source.length else { return source.length }

    let found = source.range(of: "\n", options: [], range: NSRange(location: index, length: source.length - index))

    return found.location == NSNotFound ? source.length : found.location
  }
}
