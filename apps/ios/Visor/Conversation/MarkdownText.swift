import SwiftUI
import VisorKit

/// Markdown as the web's `.markdown-body` draws it: paragraphs with inline styling and links,
/// headings, bullet, numbered and task lists with hanging indents, quotes, tables, fenced code, rules
/// and pictures, spaced as the web spaces them.
struct MarkdownText: View {
  let text: String
  var streaming = false
  /// Pictures on this Mac a reply points at load; elsewhere, as in a pull request's text, a picture
  /// shows as its description, as the web keeps other sites' pictures from loading.
  var pictures = false
  /// Sized to the text rather than the row, for a bubble as wide as what's in it.
  var hugs = false

  var body: some View {
    let blocks = Self.blocks(text)

    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
        view(block).padding(.top, index == 0 ? 0 : Self.gap(after: blocks[index - 1], before: block))
      }

      if streaming {
        Rectangle().fill(Palette.accent).frame(width: 9, height: 18).padding(.top, 6)
      }
    }
  }

  // The web's margins: 1em under a block, 1.2em over a heading and 0.5em under it.
  private static func gap(after previous: Block, before block: Block) -> CGFloat {
    if case .heading = block { return 22 }
    if case .heading = previous { return 8 }

    return 14
  }

  @ViewBuilder
  private func view(_ block: Block) -> some View {
    switch block {
    case .paragraph(let line):
      paragraph(Text(Self.inline(line)))
    case .heading(let level, let line):
      Text(Self.inline(line))
        .font(level == 1 ? .title3.weight(.semibold) : level == 2 ? .headline : .body.weight(.semibold))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)
        .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
    case .list(let items):
      VStack(alignment: .leading, spacing: 6) {
        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(item.marker)
              .foregroundStyle(item.marker.first?.isNumber == true ? Palette.muted : Palette.text)
              .frame(minWidth: 14, alignment: .leading)
            paragraph(Text(Self.inline(item.text)))
          }
          .padding(.leading, CGFloat(item.depth) * 20 + 4)
        }
      }
    case .code(let code, let language):
      CodeBlock(code: code, language: language)
    case .table(let rows):
      MarkdownTable(rows: rows)
    case .quote(let quoted):
      paragraph(Text(Self.inline(quoted)).foregroundStyle(Palette.muted))
        .padding(.leading, 14)
        .overlay(alignment: .leading) { Rectangle().fill(Palette.border).frame(width: 3) }
    case .rule:
      Rectangle().fill(Palette.border).frame(height: 1).padding(.vertical, 4)
    case .picture(let alt, let source):
      if pictures, let served = LocalImage.source(source) {
        Pictures(pictures: [.served(served)])
      } else {
        Text("[Image not loaded\(alt.isEmpty ? "" : ": \(alt)")]").font(.subheadline).foregroundStyle(Palette.muted)
      }
    }
  }

  // The web reads Markdown at 1.7 times its size; the system's body leaves about 5 points of that.
  private func paragraph(_ text: Text) -> some View {
    text
      .font(.body)
      .foregroundStyle(Palette.text)
      .lineSpacing(5)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
  }

  enum Block: Hashable {
    case paragraph(String)
    case heading(Int, String)
    case list([ListItem])
    case code(String, String?)
    case table([[String]])
    case quote(String)
    case rule
    case picture(alt: String, source: String)
  }

  struct ListItem: Hashable {
    let marker: String
    var text: String
    let depth: Int
  }

  /// Fenced code stands apart; the rest groups into paragraphs at blank lines, list items into lists
  /// (their wrapped and indented lines joining the item), and a picture into a block of its own.
  static func blocks(_ text: String) -> [Block] {
    var reader = BlockReader()

    for line in text.components(separatedBy: "\n") { reader.read(line) }

    return reader.finish()
  }

  /// Inline Markdown with code in Visor's string colour on a chip and links in the accent.
  static func inline(_ line: String) -> AttributedString {
    var text =
      (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(line)

    for run in text.runs where run.inlinePresentationIntent?.contains(.code) == true {
      text[run.range].font = .mono(15)
      text[run.range].foregroundColor = Palette.string
      text[run.range].backgroundColor = Palette.panelLight
    }

    for run in text.runs where run.link != nil {
      text[run.range].foregroundColor = Palette.accent
    }

    return text
  }
}

/// Reads Markdown a line at a time into blocks.
private struct BlockReader {
  typealias Block = MarkdownText.Block

  private(set) var blocks: [Block] = []
  private var paragraph: [String] = []
  private var code: [String]?
  private var language: String?
  // A line right after a list item, unless a blank line came between, carries on that item.
  private var inItem = false

  mutating func read(_ line: String) {
    let trimmed = line.trimmingCharacters(in: .whitespaces)

    if trimmed.hasPrefix("```") {
      if let lines = code {
        blocks.append(.code(lines.joined(separator: "\n"), language))
        code = nil
      } else {
        flush()
        code = []
        language = String(trimmed.dropFirst(3)).nilIfEmpty
      }

      return
    }

    if code != nil { return code?.append(line) ?? () }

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

    if let heading = trimmed.firstMatch(of: /^(#{1,6})\s+(.+)$/) {
      flush()
      blocks.append(.heading(heading.1.count, String(heading.2)))
    } else if trimmed.wholeMatch(of: /(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,}/) != nil {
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

  mutating func finish() -> [Block] {
    // A fence still open while a reply streams shows as code so far.
    if let lines = code { blocks.append(.code(lines.joined(separator: "\n"), language)) }

    flush()

    return blocks
  }

  private mutating func flush() {
    if !paragraph.isEmpty { blocks.append(.paragraph(paragraph.joined(separator: "\n"))) }

    paragraph = []
  }

  // A paragraph's line, a picture in it standing apart as a block of its own.
  private mutating func text(_ line: String) {
    var rest = Substring(line)

    while let picture = rest.firstMatch(of: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/) {
      let before = rest[..<picture.range.lowerBound].trimmingCharacters(in: .whitespaces)

      if !before.isEmpty { paragraph.append(before) }

      flush()
      blocks.append(.picture(alt: String(picture.1), source: String(picture.2)))
      rest = rest[picture.range.upperBound...]
    }

    if !rest.trimmingCharacters(in: .whitespaces).isEmpty { paragraph.append(String(rest)) }

    inItem = false
  }

  private static func item(_ line: String) -> MarkdownText.ListItem? {
    guard let match = line.firstMatch(of: /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/) else { return nil }

    let depth = match.1.count / 2
    var text = String(match.3)
    var marker = match.2.first?.isNumber == true ? String(match.2.dropLast()) + "." : depth == 0 ? "•" : "◦"

    if let task = text.firstMatch(of: /^\[([ xX])\]\s+/) {
      marker = task.1 == " " ? "☐" : "☑"
      text = String(text[task.range.upperBound...])
    }

    return .init(marker: marker, text: text, depth: min(depth, 4))
  }

  private mutating func add(_ item: MarkdownText.ListItem) {
    flush()
    inItem = true

    if case .list(let items) = blocks.last {
      blocks[blocks.count - 1] = .list(items + [item])
    } else {
      blocks.append(.list([item]))
    }
  }

  // A table's row, its separator row dropped, joined to the table before it.
  private mutating func row(_ line: String) {
    let cells = line.trimmingCharacters(in: CharacterSet(charactersIn: "|")).components(separatedBy: "|")
      .map { $0.trimmingCharacters(in: .whitespaces) }

    if cells.allSatisfy({ $0.allSatisfy { "-: ".contains($0) } }) { return }

    if case .table(let rows) = blocks.last {
      blocks[blocks.count - 1] = .table(rows + [cells])
    } else {
      blocks.append(.table([cells]))
    }
  }

  private mutating func quote(_ line: String) {
    if case .quote(let text) = blocks.last {
      blocks[blocks.count - 1] = .quote(text + "\n" + line)
    } else {
      blocks.append(.quote(line))
    }
  }
}

struct CodeBlock: View {
  let code: String
  var language: String?

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Text(code)
        .font(.mono(13))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)
        .padding(12)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
  }
}

extension String {
  var nilIfEmpty: String? { isEmpty ? nil : self }
}

/// A Markdown table: the header row bold, sideways scrolling when it's wider than the screen.
struct MarkdownTable: View {
  let rows: [[String]]

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
          GridRow {
            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
              Text(MarkdownText.inline(cell))
                .font(index == 0 ? .subheadline.weight(.semibold) : .subheadline)
                .foregroundStyle(index == 0 ? Palette.text : Palette.muted)
                .fixedSize()
            }
          }

          if index == 0 { Divider().overlay(Palette.border) }
        }
      }
      .padding(12)
    }
    .background(Palette.panelDark, in: .rect(cornerRadius: 10))
  }
}
