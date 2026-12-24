import SwiftUI
import VisorKit

struct MarkdownText: View {
  let text: String
  var typed: TypedMarkdown?
  var images = ImagePolicy.none
  var hugs = false
  var plain = false
  #if os(macOS)
    /// The files the owner's message mentions; other text names nothing.
    var mentionedFiles: [String]?
    @Environment(MentionLists.self) private var mentions: MentionLists?
  #endif
  @Environment(CommitLinks.self) private var links: CommitLinks?
  @Environment(\.replyComment) private var comment
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if selects {
      selectable
    } else {
      let read = typed == nil ? MarkdownRead.of(text) : nil
      let blocks = typed.map { $0.blocks.map(\.block) } ?? read?.blocks ?? []
      let commits = read.map(commits) ?? links?.ids ?? [:]

      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
          MarkdownBlockView(block: block, commits: commits, reveal: typed?.reveal(index), images: images, hugs: hugs)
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

  private var selects: Bool {
    guard !plain, typed == nil else { return false }

    #if os(macOS)
      return true
    #else
      return comment != nil
    #endif
  }

  private var selectable: some View {
    let read = MarkdownRead.of(text)
    let pieces = pieces(read)

    return VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(pieces.enumerated()), id: \.offset) { _, piece in
        Group {
          switch piece.kind {
          case .prose(let prose):
            SelectableLine(spec: SelectableSpec(text: prose), comment: comment, hugs: hugs)
              .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
              .padding(.horizontal, -ProseLook.codePad)
          case .block(let block):
            MarkdownBlockView(block: block, images: images, hugs: hugs)
          }
        }
        .padding(.top, piece.gap)
      }
    }
  }

  private func pieces(_ read: MarkdownRead) -> [MarkdownPiece] {
    #if os(macOS)
      if let mentionedFiles, let mentions, text.contains("@") {
        return read.pieces(
          naming: mentions.sources(files: mentionedFiles), commits: commits(read), size: typeSize, bright: hugs)
      }
    #endif

    return read.pieces(commits: commits(read), size: typeSize, bright: hugs)
  }

  private func commits(_ read: MarkdownRead) -> [String: String] {
    read.mentions.isEmpty ? [:] : links?.ids ?? [:]
  }

  // The web's margins: 1em under a block, 1.2em over a heading and 0.5em under it. A list or quote
  // split in two, as a typing reply's settled head and tail split one, sits as its items or lines do.
  static func gap(after previous: MarkdownBlock, before block: MarkdownBlock) -> CGFloat {
    MarkdownProse.gap(after: previous, before: block)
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
      guard let url = commits[hash].flatMap(URL.init(string:)) else { continue }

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

  #if os(macOS)
    private nonisolated static func linkFiles(in text: inout AttributedString, _ links: [String: String]) {
      for run in text.runs where run.link == nil && run.inlinePresentationIntent?.contains(.code) == true {
        guard let url = links[String(text[run.range].characters)].flatMap(URL.init(string:)) else { continue }

        text[run.range].link = url
        text[run.range].underlineStyle = .single
      }
    }
  #endif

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
    isPlainInline(line) ? line.utf16.count : String(InlineMarkdown.read(line).characters).utf16.count
  }

  private nonisolated static func parse(
    _ line: String, commits: [String: String], style: MarkdownStyle
  ) -> AttributedString {
    if commits.isEmpty && isPlainInline(line) { return AttributedString(line) }

    var text = InlineMarkdown.read(line)

    for run in text.runs where run.inlinePresentationIntent?.contains(.code) == true {
      text[run.range].font = Font.custom(style.monoSwiftUI, size: style.inlineCodeSize)
      text[run.range].foregroundColor = style.codeTextColor
      text[run.range].backgroundColor = style.codeFillColor
    }

    if !commits.isEmpty { linkCommits(&text, commits, style: style) }

    for run in text.runs where run.link != nil {
      text[run.range].foregroundColor = style.accentColor
    }

    #if os(macOS)
      linkFiles(in: &text, commits)
    #endif

    padChips(in: &text)

    return text
  }

  private nonisolated static func padChips(in text: inout AttributedString) {
    guard ProseLook.codePad > 0 else { return }

    for chip in text.runs.filter({ $0.backgroundColor != nil }).map(\.range) {
      for edge in [chip.lowerBound, chip.upperBound] where edge > text.startIndex {
        text[text.index(beforeCharacter: edge)..<edge][AttributeScopes.SwiftUIAttributes.KerningAttribute.self] =
          ProseLook.codePad
      }
    }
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
        .lineSpacing(ProseLook.codeSpacing)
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

struct MarkdownBlockView: View {
  let block: MarkdownBlock
  var commits: [String: String] = [:]
  var reveal: TextReveal?
  var images = ImagePolicy.none
  var hugs = false

  var body: some View {
    switch block {
    case .paragraph(let line):
      paragraph(line, commits, reveal: reveal)
    case .heading(let level, let line):
      heading(level, line, commits, reveal: reveal)
    case .list(let items):
      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(items.enumerated()), id: \.offset) { index, item in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(item.marker)
              .foregroundStyle(item.marker.first?.isNumber == true ? Palette.muted : textColor)
              .frame(minWidth: 14, alignment: .leading)
            paragraph(item.text, commits, reveal: index == items.count - 1 ? reveal : nil)
          }
          .padding(.leading, CGFloat(item.depth) * 20 + 4)
          .padding(.top, index == 0 ? 0 : MarkdownProse.gap(before: index, in: items))
        }
      }
    case .code(let code, let language):
      CodeBlock(code: code, language: language, reveal: reveal)
    case .table(let rows, let columns):
      MarkdownTable(rows: rows, columns: columns)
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

  private var textColor: Color { hugs ? Palette.text : ProseLook.text }

  private func paragraph(
    _ line: String, _ commits: [String: String], color: Color? = nil, reveal: TextReveal? = nil
  ) -> some View {
    Text(MarkdownText.inline(line, commits: commits))
      .font(ProseLook.body)
      .foregroundStyle(color ?? textColor)
      .lineSpacing(ProseLook.lineSpacing)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
      .revealed(reveal, em: ProseLook.em(.body))
  }

  private func heading(_ level: Int, _ line: String, _ commits: [String: String], reveal: TextReveal?) -> some View {
    Text(MarkdownText.inline(line, commits: commits))
      .font(ProseLook.heading(level))
      .foregroundStyle(Palette.text)
      .textSelection(.enabled)
      .frame(maxWidth: hugs ? nil : .infinity, alignment: .leading)
      .revealed(reveal, em: ProseLook.em(MarkdownProse.headingStyle(level)))
  }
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
