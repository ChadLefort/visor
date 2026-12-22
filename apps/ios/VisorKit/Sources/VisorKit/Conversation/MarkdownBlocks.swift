import Foundation

public enum MarkdownBlock: Hashable, Sendable {
  case paragraph(String)
  case heading(Int, String)
  case list([MarkdownListItem])
  case code(String, language: String? = nil)
  case table([[String]], [MarkdownColumn] = [])
  case quote(String)
  case rule
  case picture(alt: String, source: String)
}

public enum MarkdownColumn: Hashable, Sendable {
  case leading, center, trailing
}

public struct MarkdownListItem: Hashable, Sendable {
  public let marker: String
  public let text: String
  public let depth: Int
}

public enum MarkdownBlocks {
  public static func read(_ text: String) -> [MarkdownBlock] {
    var reader = BlockReader()

    for line in text.components(separatedBy: "\n") { reader.read(line) }

    return reader.finish()
  }
}

private struct BlockReader {
  private(set) var blocks: [MarkdownBlock] = []
  private var paragraph: [String] = []
  private var code: (fence: TypingUnits.Fence, language: String?, lines: [String])?
  private var inItem = false

  mutating func read(_ line: String) {
    if let open = code {
      if TypingUnits.closes(line, open.fence) {
        blocks.append(.code(open.lines.joined(separator: "\n"), language: open.language))
        code = nil
      } else {
        code?.lines.append(line)
      }

      return
    }

    if let fence = TypingUnits.fenceAt(line) {
      flush()
      code = (fence, Self.fenceLanguage(line, fence), [])

      return
    }

    let trimmed = line.trimmingCharacters(in: .whitespaces)

    if trimmed.isEmpty {
      flush()
      inItem = false

      return
    }

    if let item = Self.item(line) { return add(item) }

    if inItem, case .list(var items) = blocks.last, let last = items.popLast() {
      items.append(.init(marker: last.marker, text: last.text + " " + trimmed, depth: last.depth))
      blocks[blocks.count - 1] = .list(items)

      return
    }

    if trimmed.hasPrefix("#"), let heading = trimmed.firstMatch(of: /^(#{1,6})\s+(.+)$/) {
      flush()
      blocks.append(.heading(heading.1.count, String(heading.2)))
    } else if "-*_".contains(trimmed.first ?? " "),
      trimmed.wholeMatch(of: /(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,}/) != nil
    {
      flush()
      blocks.append(.rule)
    } else if trimmed.hasPrefix("|") {
      flush()
      row(trimmed)
    } else if line.hasPrefix("> ") || line == ">" {
      flush()
      quote(String(line.dropFirst(2)))
    } else {
      text(line)
    }
  }

  mutating func finish() -> [MarkdownBlock] {
    if let open = code { blocks.append(.code(open.lines.joined(separator: "\n"), language: open.language)) }

    flush()

    return blocks
  }

  private static func fenceLanguage(_ line: String, _ fence: TypingUnits.Fence) -> String? {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    let info = trimmed.dropFirst(fence.marker.count).trimmingCharacters(in: .whitespaces)
    let token = info.split(whereSeparator: \.isWhitespace).first.map(String.init)

    return token?.isEmpty == false ? token : nil
  }

  private mutating func flush() {
    if !paragraph.isEmpty { blocks.append(.paragraph(paragraph.joined(separator: "\n"))) }

    paragraph = []
  }

  private mutating func text(_ line: String) {
    var rest = Substring(line)

    while rest.contains("!["), let picture = rest.firstMatch(of: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/) {
      let before = rest[..<picture.range.lowerBound].trimmingCharacters(in: .whitespaces)

      if !before.isEmpty { paragraph.append(before) }

      flush()
      blocks.append(.picture(alt: String(picture.1), source: String(picture.2)))
      rest = rest[picture.range.upperBound...]
    }

    if !rest.trimmingCharacters(in: .whitespaces).isEmpty { paragraph.append(String(rest)) }

    inItem = false
  }

  private static let item = Pattern(#"^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)\z"#)

  private static func item(_ line: String) -> MarkdownListItem? {
    guard let lead = line.first(where: { !$0.isWhitespace }), "-*+".contains(lead) || lead.isWholeNumber,
      let match = item.first(in: line)
    else { return nil }

    let parts = line as NSString
    let bullet = parts.substring(with: match.range(at: 2))
    let depth = parts.substring(with: match.range(at: 1)).count / 2
    var text = parts.substring(with: match.range(at: 3))
    var marker = bullet.first?.isNumber == true ? String(bullet.dropLast()) + "." : depth == 0 ? "•" : "◦"

    if text.hasPrefix("["), let task = text.firstMatch(of: /^\[([ xX])\]\s+/) {
      marker = task.1 == " " ? "☐" : "☑"
      text = String(text[task.range.upperBound...])
    }

    return .init(marker: marker, text: text, depth: min(depth, 4))
  }

  private mutating func add(_ item: MarkdownListItem) {
    flush()
    inItem = true

    if case .list(let items) = blocks.last {
      blocks[blocks.count - 1] = .list(items + [item])
    } else {
      blocks.append(.list([item]))
    }
  }

  private mutating func row(_ line: String) {
    let cells = Self.cells(line)

    if cells.allSatisfy({ $0.allSatisfy { "-: ".contains($0) } }) {
      if case .table(let rows, []) = blocks.last { blocks[blocks.count - 1] = .table(rows, cells.map(Self.column)) }

      return
    }

    if case .table(let rows, let columns) = blocks.last {
      blocks[blocks.count - 1] = .table(rows + [cells], columns)
    } else {
      blocks.append(.table([cells]))
    }
  }

  private static func column(_ rule: String) -> MarkdownColumn {
    guard rule.hasSuffix(":") else { return .leading }

    return rule.hasPrefix(":") ? .center : .trailing
  }

  // GFM ends a cell at any pipe but an escaped one, which reads as a plain pipe, in code too.
  private static func cells(_ line: String) -> [String] {
    var cells: [String] = []
    var cell = ""
    var escaped = false

    for character in line {
      if escaped {
        cell += character == "|" ? "|" : "\\\(character)"
        escaped = false
      } else if character == "\\" {
        escaped = true
      } else if character == "|" {
        cells.append(cell)
        cell = ""
      } else {
        cell.append(character)
      }
    }

    if escaped { cell += "\\" }

    // The line starts with a pipe, so the first is empty; a closing pipe leaves nothing after it.
    cells.removeFirst()

    if !cell.trimmingCharacters(in: .whitespaces).isEmpty { cells.append(cell) }

    return cells.map { $0.trimmingCharacters(in: .whitespaces) }
  }

  private mutating func quote(_ line: String) {
    if case .quote(let text) = blocks.last {
      blocks[blocks.count - 1] = .quote(text + "\n" + line)
    } else {
      blocks.append(.quote(line))
    }
  }
}
