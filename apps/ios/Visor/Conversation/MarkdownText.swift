import SwiftUI

/// A reply's Markdown: paragraphs with inline styling and links, bullets, headings and fenced code.
struct MarkdownText: View {
  let text: String
  var streaming = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      ForEach(Array(Self.blocks(text).enumerated()), id: \.offset) { _, block in
        switch block {
        case .code(let code, let language):
          CodeBlock(code: code, language: language)
        case .table(let rows):
          MarkdownTable(rows: rows)
        case .quote(let quoted):
          Text(Self.inline(quoted))
            .foregroundStyle(Palette.muted)
            .padding(.leading, 12)
            .overlay(alignment: .leading) { Rectangle().fill(Palette.border).frame(width: 3) }
        case .text(let line):
          Text(Self.inline(line))
            .font(line.hasPrefix("#") ? .headline : .body)
            .foregroundStyle(Palette.text)
            .lineSpacing(3)
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      }

      if streaming {
        Rectangle().fill(Palette.accent).frame(width: 9, height: 18)
      }
    }
  }

  enum Block {
    case text(String)
    case code(String, String?)
    case table([[String]])
    case quote(String)
  }

  /// Fenced code stands apart; the rest groups into paragraphs at blank lines.
  static func blocks(_ text: String) -> [Block] {
    var blocks: [Block] = []
    var paragraph: [String] = []
    var code: [String]?
    var language: String?

    func flush() {
      if !paragraph.isEmpty { blocks.append(.text(paragraph.joined(separator: "\n"))) }

      paragraph = []
    }

    for line in text.components(separatedBy: "\n") {
      if line.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
        if let lines = code {
          blocks.append(.code(lines.joined(separator: "\n"), language))
          code = nil
        } else {
          flush()
          code = []
          language = String(line.trimmingCharacters(in: .whitespaces).dropFirst(3)).nilIfEmpty
        }
      } else if code != nil {
        code?.append(line)
      } else if line.trimmingCharacters(in: .whitespaces).isEmpty {
        flush()
      } else if line.trimmingCharacters(in: .whitespaces).hasPrefix("|") {
        flush()
        appendRow(line, to: &blocks)
      } else if line.hasPrefix("> ") || line == ">" {
        flush()
        appendQuote(String(line.dropFirst(2)), to: &blocks)
      } else {
        paragraph.append(line)
      }
    }

    // A fence still open while a reply streams shows as code so far.
    if let lines = code { blocks.append(.code(lines.joined(separator: "\n"), language)) }

    flush()

    return blocks
  }

  // A table's row, its separator row dropped, joined to the table before it.
  private static func appendRow(_ line: String, to blocks: inout [Block]) {
    let cells = line.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "|"))
      .components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }

    if cells.allSatisfy({ $0.allSatisfy { "-: ".contains($0) } }) { return }

    if case .table(let rows) = blocks.last {
      blocks[blocks.count - 1] = .table(rows + [cells])
    } else {
      blocks.append(.table([cells]))
    }
  }

  private static func appendQuote(_ line: String, to blocks: inout [Block]) {
    if case .quote(let text) = blocks.last {
      blocks[blocks.count - 1] = .quote(text + "\n" + line)
    } else {
      blocks.append(.quote(line))
    }
  }

  /// Inline Markdown with code in Visor's string colour on a chip, bullets as dots and headings bold.
  static func inline(_ line: String) -> AttributedString {
    let source = line.components(separatedBy: "\n").map { row -> String in
      let hashes = row.prefix { $0 == "#" }.count

      if (1...6).contains(hashes), row.dropFirst(hashes).hasPrefix(" ") { return String(row.dropFirst(hashes + 1)) }

      let indent = row.prefix { $0 == " " }
      let rest = row.dropFirst(indent.count)

      if rest.hasPrefix("- ") || rest.hasPrefix("* ") { return indent + "•  " + rest.dropFirst(2) }

      return row
    }.joined(separator: "\n")

    var text =
      (try? AttributedString(markdown: source, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(source)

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
