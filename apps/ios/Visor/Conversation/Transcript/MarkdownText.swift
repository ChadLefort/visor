import SwiftUI
import VisorKit

struct MarkdownText: View {
  let text: String
  var typed: TypedMarkdown?
  var images = ImagePolicy.none
  var hugs = false
  @Environment(CommitLinks.self) private var links: CommitLinks?
  @Environment(\.replyComment) private var comment
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if let comment, typed == nil {
      selectable(comment)
    } else {
      let read = typed == nil ? MarkdownRead.of(text) : nil
      let blocks = typed.map { $0.blocks.map(\.block) } ?? read?.blocks ?? []
      let commits = read.map(commits) ?? links?.ids ?? [:]

      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
          view(block, commits: commits, reveal: typed?.reveal(index))
            .padding(.top, index == 0 ? 0 : Self.gap(after: blocks[index - 1], before: block))
        }

        if let typed, !typed.blocks.contains(where: \.cursor) {
          let size = Caret.size(ProseLook.em(.body))

          Rectangle()
            .fill(typed.lit ? Palette.accent : .clear)
            .frame(width: size.width, height: size.height)
            .padding(.leading, Caret.gap(ProseLook.em(.body)))
            .padding(.top, blocks.isEmpty ? 0 : 6)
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
            view(block, commits: [:], reveal: nil)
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
    MarkdownProse.gap(after: previous, before: block)
  }

  @ViewBuilder
  private func view(_ block: MarkdownBlock, commits: [String: String], reveal: TextReveal?) -> some View {
    switch block {
    case .paragraph(let line):
      paragraph(line, commits, reveal: reveal)
    case .heading(let level, let line):
      heading(level, line, commits, reveal: reveal)
    case .list(let items):
      VStack(alignment: .leading, spacing: 6) {
        ForEach(Array(items.enumerated()), id: \.offset) { index, item in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(item.marker)
              .foregroundStyle(item.marker.first?.isNumber == true ? Palette.muted : Palette.text)
              .frame(minWidth: 14, alignment: .leading)
            paragraph(item.text, commits, reveal: index == items.count - 1 ? reveal : nil)
          }
          .padding(.leading, CGFloat(item.depth) * 20 + 4)
        }
      }
    case .code(let code, let language):
      CodeBlock(code: code, language: language, reveal: reveal)
    case .table(let rows):
      MarkdownTable(rows: rows)
    case .quote(let quoted):
      paragraph(quoted, commits, color: Palette.muted, reveal: reveal)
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
  private func paragraph(
    _ line: String, _ commits: [String: String], color: Color = Palette.text, reveal: TextReveal? = nil
  ) -> some View {
    Text(Self.inline(line, commits: commits))
      .font(ProseLook.body)
      .foregroundStyle(color)
      .lineSpacing(MarkdownProse.bodySpacing)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
      .revealed(reveal, em: ProseLook.em(.body))
  }

  private func heading(_ level: Int, _ line: String, _ commits: [String: String], reveal: TextReveal?) -> some View {
    Text(Self.inline(line, commits: commits))
      .font(ProseLook.heading(level))
      .foregroundStyle(Palette.text)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
      .revealed(reveal, em: ProseLook.em(MarkdownProse.headingStyle(level)))
  }

  private nonisolated(unsafe) static let inlineCache: NSCache<NSString, CachedInline> = {
    let cache = NSCache<NSString, CachedInline>()

    #if os(macOS)
      cache.countLimit = 4000
    #else
      cache.countLimit = 400
    #endif

    return cache
  }()

  private nonisolated final class CachedInline: NSObject {
    let theme: VisorTheme
    let value: AttributedString

    init(theme: VisorTheme, value: AttributedString) {
      self.theme = theme
      self.value = value
    }
  }

  private nonisolated static func linkCommits(
    _ text: inout AttributedString, _ commits: [String: String], style: MarkdownStyle
  ) {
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
          text[range].font = Font.custom(style.monoSwiftUI, size: style.inlineCodeSize)
          text[range].backgroundColor = style.panelLightColor
        }

        from = range.upperBound
      }
    }
  }

  nonisolated static func isPlainInline(_ line: String) -> Bool {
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
    inline(line, commits: commits, style: MarkdownStyle.current(size: .large))
  }

  nonisolated static func inline(
    _ line: String, commits: [String: String], style: MarkdownStyle
  ) -> AttributedString {
    if commits.isEmpty && isPlainInline(line) { return AttributedString(line) }

    if commits.isEmpty, let cached = inlineCache.object(forKey: line as NSString), cached.theme == style.theme {
      return cached.value
    }

    let text = parse(line, commits: commits, style: style)

    if commits.isEmpty {
      inlineCache.setObject(CachedInline(theme: style.theme, value: text), forKey: line as NSString)
    }

    return text
  }

  /// How many UTF-16 units of `line` draw once its Markdown is read.
  nonisolated static func drawnLength(_ line: String) -> Int {
    isPlainInline(line) ? line.utf16.count : String(read(line).characters).utf16.count
  }

  private nonisolated static func read(_ line: String) -> AttributedString {
    (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(line)
  }

  private nonisolated static func parse(
    _ line: String, commits: [String: String], style: MarkdownStyle
  ) -> AttributedString {
    if commits.isEmpty && isPlainInline(line) { return AttributedString(line) }

    var text = read(line)

    for run in text.runs where run.inlinePresentationIntent?.contains(.code) == true {
      text[run.range].font = Font.custom(style.monoSwiftUI, size: style.inlineCodeSize)
      text[run.range].foregroundColor = style.codeTextColor
      text[run.range].backgroundColor = style.codeFillColor
    }

    if !commits.isEmpty { linkCommits(&text, commits, style: style) }

    for run in text.runs where run.link != nil {
      text[run.range].foregroundColor = style.accentColor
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
  var reveal: TextReveal?

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      content
        .textSelection(.enabled)
        .padding(12)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .horizontalTranscriptFade()
    .background(Palette.panelDark, in: .rect(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
    .copiesCode(code)
  }

  @ViewBuilder
  private var content: some View {
    if let language, reveal == nil {
      ShikiCodeText(text: code, language: language, fontSize: 13)
    } else {
      Text(code).font(.mono(13)).foregroundStyle(Palette.text).revealed(reveal, em: 13)
    }
  }
}

struct MarkdownTable: View {
  let rows: [[String]]
  @Environment(\.transcriptColumnWidth) private var columnWidth
  @State private var room: CGFloat = 0

  var body: some View {
    if ProseLook.tableLines { lined } else { plain }
  }

  private var lined: some View {
    let edge = Palette.text.opacity(0.1)
    let minWidth = columnWidth.map { max(0, $0 - AssistantMark.size - AssistantMark.gap) } ?? room

    return ScrollView(.horizontal, showsIndicators: false) {
      Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
          if index > 0 { edge.frame(height: 1) }

          GridRow {
            ForEach(Array(row.enumerated()), id: \.offset) { column, cell in
              Text(MarkdownText.inline(cell))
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
      .frame(minWidth: minWidth, alignment: .leading)
      .clipShape(.rect(cornerRadius: 10))
      .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(edge) }
    }
    .horizontalTranscriptFade()
    .modifier(FallbackWidthReader(enabled: columnWidth == nil, room: $room))
  }

  private var plain: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
          GridRow {
            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
              Text(MarkdownText.inline(cell))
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
    .horizontalTranscriptFade()
    .background(Palette.panelDark, in: .rect(cornerRadius: 10))
  }
}

private struct FallbackWidthReader: ViewModifier {
  let enabled: Bool
  @Binding var room: CGFloat

  @ViewBuilder
  func body(content: Content) -> some View {
    if enabled {
      content.onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        room = $0
      }
    } else {
      content
    }
  }
}

extension EnvironmentValues {
  @Entry var transcriptColumnWidth: CGFloat?
}

extension View {
  func horizontalTranscriptFade() -> some View {
    #if os(macOS)
      modifier(HorizontalTranscriptFade())
    #else
      self
    #endif
  }
}

#if os(macOS)
  private struct HorizontalTranscriptFade: ViewModifier {
    @State private var edges: (leading: CGFloat, trailing: CGFloat) = (0, 0)

    func body(content: Content) -> some View {
      let tracked =
        content
        .scrollEdgeEffectHidden(true, for: .all)
        .onScrollGeometryChange(for: CGSize.self) { geometry in
          let leadingPast = geometry.contentOffset.x + geometry.contentInsets.leading
          let trailingPast =
            geometry.contentSize.width + geometry.contentInsets.trailing - geometry.containerSize.width
            - geometry.contentOffset.x

          return CGSize(
            width: ScrollFadeReach.fade(leadingPast),
            height: ScrollFadeReach.fade(trailingPast))
        } action: { _, next in
          if edges.leading != next.width || edges.trailing != next.height {
            edges = (next.width, next.height)
          }
        }

      if edges.leading > 0 || edges.trailing > 0 {
        tracked.mask {
          HStack(spacing: 0) {
            LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
              .frame(width: edges.leading)
            Color.black
            LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
              .frame(width: edges.trailing)
          }
        }
      } else {
        tracked
      }
    }
  }
#endif
