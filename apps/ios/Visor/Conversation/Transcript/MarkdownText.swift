import SwiftUI
import VisorKit

struct MarkdownText: View {
  private struct CursorKey: Hashable {
    let lit: Bool
    let emTenths: Int
    let theme: VisorTheme
  }

  private static var cursorImages: [CursorKey: Image] = [:]

  let text: String
  var precomputedBlocks: [MarkdownBlock]?
  var cursor: Bool?
  var images = ImagePolicy.none
  var hugs = false
  @Environment(CommitLinks.self) private var links: CommitLinks?
  @Environment(\.replyComment) private var comment
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if let comment, cursor == nil {
      selectable(comment)
    } else {
      let read = cursor == nil && precomputedBlocks == nil ? MarkdownRead.of(text) : nil
      let blocks = precomputedBlocks ?? read?.blocks ?? MarkdownBlocks.read(text)
      let commits = read.map(commits) ?? links?.ids ?? [:]

      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
          view(block, commits: commits)
            .padding(.top, index == 0 ? 0 : Self.gap(after: blocks[index - 1], before: block))
        }

        if let cursor, !text.contains(TypingUnits.cursorMark) {
          Self.cursor(cursor, em: ProseLook.em(.body)).padding(.top, blocks.isEmpty ? 0 : 6)
        }
      }
    }
  }

  private func selectable(_ comment: ReplyComment) -> some View {
    let read = MarkdownRead.of(text)
    let pieces = read.pieces(commits: commits(read), size: typeSize)

    return VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(pieces.enumerated()), id: \.offset) { _, piece in
        Group {
          switch piece.kind {
          case .prose(let prose):
            SelectableLine(spec: SelectableSpec(text: prose), comment: comment)
              .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
          case .block(let block):
            view(block, commits: [:])
          }
        }
        .padding(.top, piece.gap)
      }
    }
  }

  private func commits(_ read: MarkdownRead) -> [String: String] {
    read.hashes.isEmpty ? [:] : links?.ids ?? [:]
  }

  // The web's margins: 1em under a block, 1.2em over a heading and 0.5em under it. A list or quote
  // split in two, as a typing reply's settled head and tail split one, sits as its items or lines do.
  static func gap(after previous: MarkdownBlock, before block: MarkdownBlock) -> CGFloat {
    switch (previous, block) {
    case (_, .heading): 22
    case (.heading, _): 8
    case (.list, .list): 6
    case (.quote, .quote): 5
    default: 14
    }
  }

  @ViewBuilder
  private func view(_ block: MarkdownBlock, commits: [String: String]) -> some View {
    switch block {
    case .paragraph(let line):
      paragraph(line, commits)
    case .heading(let level, let line):
      heading(level, line, commits)
    case .list(let items):
      VStack(alignment: .leading, spacing: 6) {
        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(item.marker)
              .foregroundStyle(item.marker.first?.isNumber == true ? Palette.muted : Palette.text)
              .frame(minWidth: 14, alignment: .leading)
            paragraph(item.text, commits)
          }
          .padding(.leading, CGFloat(item.depth) * 20 + 4)
        }
      }
    case .code(let code, let language):
      CodeBlock(code: code, language: language, cursor: cursor)
    case .table(let rows):
      MarkdownTable(rows: rows, cursor: cursor)
    case .quote(let quoted):
      paragraph(quoted, commits, color: Palette.muted)
        .padding(.leading, 14)
        .overlay(alignment: .leading) { Rectangle().fill(Palette.border).frame(width: 3) }
    case .rule:
      Rectangle().fill(Palette.border).frame(height: 1).padding(.vertical, 4)
    case .picture(let alt, let source):
      if let served = images.source(source) {
        Pictures(pictures: [.served(served)])
      } else {
        Text("[Image not loaded\(alt.isEmpty ? "" : ": \(alt)")]").font(ChatFont.subheadline).foregroundStyle(
          Palette.muted)
      }
    }
  }

  // The web reads Markdown at 1.7 times its size; the system's body leaves about 5 points of that.
  private func paragraph(_ line: String, _ commits: [String: String], color: Color = Palette.text) -> some View {
    words(line, commits)
      .font(ProseLook.body)
      .foregroundStyle(color)
      .lineSpacing(MarkdownProse.bodySpacing)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
  }

  private func heading(_ level: Int, _ line: String, _ commits: [String: String]) -> some View {
    words(line, commits, style: MarkdownProse.headingStyle(level))
      .font(ProseLook.heading(level))
      .foregroundStyle(Palette.text)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
  }

  private func words(_ line: String, _ commits: [String: String], style: PlatformFont.TextStyle = .body) -> Text {
    Self.words(line, cursor: cursor, em: ProseLook.em(style), commits: commits)
  }

  static func words(_ line: String, cursor: Bool?, em: CGFloat, commits: [String: String] = [:]) -> Text {
    guard let mark = line.range(of: TypingUnits.cursorMark) else { return Text(inline(line, commits: commits)) }

    let before = Text(inline(String(line[..<mark.lowerBound]), commits: commits))
    let after = Text(inline(String(line[mark.upperBound...]), commits: commits))

    guard let cursor else { return Text("\(before)\(after)") }

    return Text("\(before)\(Self.cursor(cursor, em: em))\(after)")
  }

  /// The caret a tenth of an em under the baseline. The gap is part of the picture and a word joiner
  /// holds it to the letter before it, so it never wraps onto a line of its own.
  static func cursor(_ lit: Bool, em: CGFloat) -> Text {
    let key = CursorKey(lit: lit, emTenths: Int((em * 10).rounded()), theme: ThemeStore.shared.theme)
    let image: Image

    if let cached = cursorImages[key] {
      image = cached
    } else {
      let gap = Caret.gap(em).rounded()
      let size = Caret.size(em)
      let block = CGRect(x: gap, y: 0, width: size.width.rounded(), height: size.height.rounded())
      let rendered = Image(size: CGSize(width: block.maxX, height: block.height)) { context in
        context.fill(Path(block), with: .color(lit ? Palette.accent : .clear))
      }

      if cursorImages.count >= 16 { cursorImages.removeAll(keepingCapacity: true) }

      cursorImages[key] = rendered
      image = rendered
    }

    return Text("\u{2060}\(Text(image).baselineOffset(-em * 0.1))")
  }

  private static func linkCommits(_ text: inout AttributedString, _ commits: [String: String]) {
    let word = { (character: Character?) in
      character.map { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" } ?? false
    }

    for hash in CommitMentions.candidates(String(text.characters)) {
      guard let id = commits[hash], let url = URL(string: "\(CommitLinks.scheme):\(id)") else { continue }

      var from = text.startIndex

      while let range = text[from...].range(of: hash) {
        let before =
          range.lowerBound > text.startIndex ? text.characters[text.index(beforeCharacter: range.lowerBound)] : nil
        let after = range.upperBound < text.endIndex ? text.characters[range.upperBound] : nil

        if !word(before), !word(after) {
          text[range].link = url
          text[range].font = .mono(ProseLook.inlineCode)
          text[range].backgroundColor = Palette.panelLight
        }

        from = range.upperBound
      }
    }
  }

  static func isPlainInline(_ line: String) -> Bool {
    for byte in line.utf8 {
      switch byte {
      case 0x2A, 0x5F, 0x60, 0x5B, 0x5D, 0x7E, 0x5C, 0x3C, 0x26, 0x3A:
        return false
      default:
        continue
      }
    }

    return !line.contains("www.")
  }

  static func inline(_ line: String, commits: [String: String] = [:]) -> AttributedString {
    if commits.isEmpty && isPlainInline(line) { return AttributedString(line) }

    var text =
      (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(line)

    for run in text.runs where run.inlinePresentationIntent?.contains(.code) == true {
      text[run.range].font = .mono(ProseLook.inlineCode)
      text[run.range].foregroundColor = ProseLook.codeText
      text[run.range].backgroundColor = ProseLook.codeFill
    }

    if !commits.isEmpty { linkCommits(&text, commits) }

    for run in text.runs where run.link != nil {
      text[run.range].foregroundColor = Palette.accent
    }

    return text
  }
}

enum Caret {
  static func size(_ em: CGFloat) -> CGSize { CGSize(width: em * 0.55, height: em * 0.95) }
  static func gap(_ em: CGFloat) -> CGFloat { em * 0.08 }
}

struct CodeBlock: View {
  let code: String
  var language: String?
  var cursor: Bool?

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      content
        .textSelection(.enabled)
        .padding(12)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
    .copiesCode(code.replacingOccurrences(of: TypingUnits.cursorMark, with: ""))
  }

  @ViewBuilder
  private var content: some View {
    if let language, !code.contains(TypingUnits.cursorMark) {
      ShikiCodeText(text: code, language: language, fontSize: 13)
    } else {
      text.font(.mono(13)).foregroundStyle(Palette.text)
    }
  }

  // A typing reply's cursor goes after the code it has typed, never inside it as a character.
  private var text: Text {
    guard let mark = code.range(of: TypingUnits.cursorMark) else { return Text(code) }

    let typed = Text(code.replacingCharacters(in: mark, with: ""))

    guard let cursor else { return typed }

    return Text("\(typed)\(MarkdownText.cursor(cursor, em: 13))")
  }
}

struct MarkdownTable: View {
  let rows: [[String]]
  var cursor: Bool?
  @State private var room: CGFloat = 0

  var body: some View {
    if ProseLook.tableLines { lined } else { plain }
  }

  private var lined: some View {
    let edge = Palette.text.opacity(0.1)

    return ScrollView(.horizontal, showsIndicators: false) {
      Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
          if index > 0 { edge.frame(height: 1) }

          GridRow {
            ForEach(Array(row.enumerated()), id: \.offset) { column, cell in
              MarkdownText.words(cell, cursor: cursor, em: ProseLook.em(.subheadline))
                .font(index == 0 ? ProseLook.table.weight(.semibold) : ProseLook.table)
                .foregroundStyle(Palette.text)
                .fixedSize()
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(index == 0 ? Palette.text.opacity(0.05) : .clear)
                .overlay(alignment: .leading) {
                  if column > 0 { edge.frame(width: 1) }
                }
            }
          }
        }
      }
      .frame(minWidth: room, alignment: .leading)
      .clipShape(.rect(cornerRadius: 10))
      .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(edge) }
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      room = $0
    }
  }

  private var plain: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
          GridRow {
            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
              MarkdownText.words(cell, cursor: cursor, em: ProseLook.em(.subheadline))
                .font(index == 0 ? ProseLook.table.weight(.semibold) : ProseLook.table)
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
