import SwiftUI
import Synchronization
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

extension NSAttributedString.Key {
  nonisolated static let markdownQuote = NSAttributedString.Key("VisorMarkdownQuote")
  nonisolated static let markdownMarker = NSAttributedString.Key("VisorMarkdownMarker")
  nonisolated static let markdownBlock = NSAttributedString.Key("VisorMarkdownBlock")
  nonisolated static let markdownCodeBlock = NSAttributedString.Key("VisorMarkdownCodeBlock")
  nonisolated static let markdownCodeChipBorder = NSAttributedString.Key("VisorMarkdownCodeChipBorder")
  nonisolated static let markdownMention = NSAttributedString.Key("VisorMarkdownMention")
  nonisolated static let markdownHidden = NSAttributedString.Key("VisorMarkdownHidden")
  nonisolated static let markdownSymbol = NSAttributedString.Key("VisorMarkdownSymbol")
  nonisolated static let markdownTaskCheckbox = NSAttributedString.Key("VisorMarkdownTaskCheckbox")
}

nonisolated final class MarkdownCodeBlockStyle: NSObject {
  let fill: ProseColor
  let border: ProseColor

  init(fill: ProseColor, border: ProseColor) {
    self.fill = fill
    self.border = border
  }
}

nonisolated final class MarkdownTaskCheckboxStyle: NSObject {
  let checked: Bool
  let fill: ProseColor
  let border: ProseColor
  let check: ProseColor

  init(checked: Bool, fill: ProseColor, border: ProseColor, check: ProseColor) {
    self.checked = checked
    self.fill = fill
    self.border = border
    self.check = check
  }
}

nonisolated final class MarkdownSpan: NSObject {
  let heading: Bool
  let lead: String?

  init(heading: Bool = false, lead: String? = nil) {
    self.heading = heading
    self.lead = lead
  }
}

// oxlint-disable-next-line visor/comments -- NSFont is immutable and thread-safe but AppKit does not mark it Sendable
nonisolated struct MarkdownStyle: @unchecked Sendable {
  let theme: VisorTheme
  let size: DynamicTypeSize
  let bodyFont: PlatformFont
  let title3Font: PlatformFont
  let headlineFont: PlatformFont
  let subheadlineFont: PlatformFont
  let monoFont: PlatformFont
  let monoSwiftUI: String
  let inlineCodeSize: CGFloat
  let longestRun: Int
  let textColor: ProseColor
  let mutedColor: ProseColor
  let borderColor: ProseColor
  let accentColor: Color
  let codeTextColor: Color
  let codeFillColor: Color
  let panelLightColor: Color

  @MainActor
  static func current(size: DynamicTypeSize) -> MarkdownStyle {
    let monoFace = Fonts.monoFace
    let inlineCodeSize = ProseLook.inlineCode
    let monoFont =
      PlatformFont(name: monoFace, size: inlineCodeSize)
      ?? .monospacedSystemFont(ofSize: inlineCodeSize, weight: .regular)

    return MarkdownStyle(
      theme: ThemeStore.shared.theme,
      size: size,
      bodyFont: PlatformFont.systemFont(ofSize: ProseLook.em(.body)),
      title3Font: PlatformFont.systemFont(ofSize: ProseLook.em(.title3), weight: .semibold),
      headlineFont: PlatformFont.systemFont(ofSize: ProseLook.em(.headline), weight: .semibold),
      subheadlineFont: PlatformFont.systemFont(ofSize: ProseLook.em(.body), weight: .semibold),
      monoFont: monoFont,
      monoSwiftUI: Fonts.mono,
      inlineCodeSize: inlineCodeSize,
      longestRun: ProseLook.longestRun,
      textColor: ProseLook.color("text"),
      mutedColor: ProseLook.color("muted"),
      borderColor: ProseLook.color("border"),
      accentColor: Palette.accent,
      codeTextColor: ProseLook.codeText,
      codeFillColor: ProseLook.codeFill,
      panelLightColor: Palette.panelLight)
  }

  func headingFont(_ level: Int) -> PlatformFont {
    level == 1 ? title3Font : level == 2 ? headlineFont : subheadlineFont
  }
}

nonisolated final class MarkdownRead: @unchecked Sendable {
  let blocks: [MarkdownBlock]
  let hashes: [String]
  private let drawn = Mutex<(look: Look, pieces: [MarkdownPiece])?>(nil)

  private struct Look: Hashable, Sendable {
    let theme: VisorTheme
    let size: DynamicTypeSize
    let commits: [String: String]
  }

  private nonisolated(unsafe) static let cache: NSCache<NSString, MarkdownRead> = {
    let cache = NSCache<NSString, MarkdownRead>()

    #if os(macOS)
      cache.countLimit = 2000
      cache.totalCostLimit = 48 * 1024 * 1024
    #else
      cache.countLimit = 180
      cache.totalCostLimit = 8 * 1024 * 1024
    #endif

    return cache
  }()

  private static let registeredLowMemory: Void = {
    Task { @MainActor in
      LowMemory.clears { MarkdownRead.cache.removeAllObjects() }
    }
  }()

  private init(_ text: String) {
    blocks = MarkdownBlocks.read(text)
    hashes = CommitMentions.candidates(text)
  }

  static func of(_ text: String) -> MarkdownRead {
    _ = registeredLowMemory

    if let read = cache.object(forKey: text as NSString) { return read }

    let read = MarkdownRead(text)

    cache.setObject(read, forKey: text as NSString, cost: max(256, text.utf8.count * 8))

    return read
  }

  @MainActor
  func pieces(commits: [String: String], size: DynamicTypeSize) -> [MarkdownPiece] {
    pieces(commits: commits, style: MarkdownStyle.current(size: size))
  }

  func pieces(commits: [String: String], style: MarkdownStyle) -> [MarkdownPiece] {
    let relevant = commits.isEmpty ? [:] : commits.filter { hashes.contains($0.key) }
    let look = Look(theme: style.theme, size: style.size, commits: relevant)

    if let cached = drawn.withLock({ $0?.look == look ? $0?.pieces : nil }) { return cached }

    let built = MarkdownPiece.pieces(blocks, commits: relevant, style: style)

    drawn.withLock { $0 = (look, built) }

    return built
  }

  #if os(macOS)
    @concurrent static func prewarm(
      texts: [String], style: MarkdownStyle, commits: [String: String]
    ) async -> [CodeHighlight.Request] {
      var codes: [CodeHighlight.Request] = []

      for text in texts {
        if Task.isCancelled { return codes }

        let read = MarkdownRead.of(text)

        _ = read.pieces(commits: commits, style: style)

        if codes.count < 24 {
          for block in read.blocks {
            if case .code(let code, let language?) = block, !code.isEmpty {
              codes.append(CodeHighlight.Request(text: code, language: language))

              if codes.count >= 24 { break }
            }
          }
        }
      }

      return codes
    }
  #endif
}

nonisolated struct MarkdownPiece: @unchecked Sendable {
  enum Kind {
    case prose(NSAttributedString)
    case block(MarkdownBlock)
  }

  let kind: Kind
  let gap: CGFloat

  static func pieces(_ blocks: [MarkdownBlock], commits: [String: String], style: MarkdownStyle) -> [MarkdownPiece] {
    var pieces: [MarkdownPiece] = []
    var run: MarkdownProse?
    var previous: MarkdownBlock?

    for block in blocks {
      let gap = previous.map { MarkdownProse.gap(after: $0, before: block) } ?? 0

      if MarkdownProse.holds(block), let run, let previous, !run.full {
        run.add(block, after: previous, gap: gap)
      } else {
        if let done = run { pieces.append(MarkdownPiece(kind: .prose(done.text), gap: done.gap)) }

        run = MarkdownProse.holds(block) ? MarkdownProse(block, gap: gap, commits: commits, style: style) : nil

        if run == nil { pieces.append(MarkdownPiece(kind: .block(block), gap: gap)) }
      }

      previous = block
    }

    if let run { pieces.append(MarkdownPiece(kind: .prose(run.text), gap: run.gap)) }

    return pieces
  }
}

nonisolated final class MarkdownProse {
  static let bodySpacing: CGFloat = 5

  let gap: CGFloat
  private let commits: [String: String]
  private let style: MarkdownStyle
  private let built = NSMutableAttributedString()

  init(_ block: MarkdownBlock, gap: CGFloat, commits: [String: String], style: MarkdownStyle) {
    self.gap = gap
    self.commits = commits
    self.style = style
    add(block, spacing: 0)
  }

  var text: NSAttributedString { NSAttributedString(attributedString: built) }
  var full: Bool { built.length >= style.longestRun }

  static func gap(after previous: MarkdownBlock, before block: MarkdownBlock) -> CGFloat {
    switch (previous, block) {
    case (_, .heading): 22
    case (.heading, _): 8
    case (.list, .list): 6
    case (.quote, .quote): 5
    default: 14
    }
  }

  static func words(_ text: NSAttributedString) -> String {
    var words = ""

    text.enumerateAttribute(.markdownMarker, in: NSRange(location: 0, length: text.length)) { marker, range, _ in
      if marker == nil { words += (text.string as NSString).substring(with: range) }
    }

    return words
  }

  static func holds(_ block: MarkdownBlock) -> Bool {
    switch block {
    case .paragraph, .heading, .list, .quote: true
    case .code, .table, .rule, .picture: false
    }
  }

  static func headingStyle(_ level: Int) -> PlatformFont.TextStyle {
    level == 1 ? .title3 : level == 2 ? .headline : .body
  }

  func add(_ block: MarkdownBlock, after previous: MarkdownBlock, gap: CGFloat) {
    let above: CGFloat = if case .heading = previous { 0 } else { Self.bodySpacing }

    add(block, spacing: max(0, gap - above))
  }

  private func add(_ block: MarkdownBlock, spacing: CGFloat) {
    switch block {
    case .paragraph(let line):
      append(
        words(line, font: style.bodyFont, color: style.textColor, style: Self.paragraphStyle(Self.bodySpacing)),
        spacing: spacing)
    case .heading(let level, let line):
      append(
        words(line, font: style.headingFont(level), color: style.textColor, style: Self.paragraphStyle(0)),
        spacing: spacing, as: MarkdownSpan(heading: true))
    case .quote(let quoted):
      let paragraph = Self.paragraphStyle(Self.bodySpacing, indent: 14, hanging: 14)
      let piece = words(quoted, font: style.bodyFont, color: style.mutedColor, style: paragraph)

      piece.addAttribute(.markdownQuote, value: style.borderColor, range: NSRange(location: 0, length: piece.length))
      append(piece, spacing: spacing)
    case .list(let items):
      for (index, item) in items.enumerated() {
        append(
          self.item(item, font: style.bodyFont, color: style.textColor),
          spacing: index == 0 ? spacing : 6 - Self.bodySpacing,
          as: MarkdownSpan(lead: Self.spoken(item.marker)))
      }
    case .code, .table, .rule, .picture:
      break
    }
  }

  private func item(_ item: MarkdownListItem, font: PlatformFont, color: ProseColor) -> NSMutableAttributedString {
    let indent = CGFloat(item.depth) * 20 + 4
    let marker = (item.marker as NSString).size(withAttributes: [.font: font]).width.rounded(.up)
    let column = indent + max(14, marker) + 8
    let paragraph = Self.paragraphStyle(Self.bodySpacing, indent: indent, hanging: column)

    paragraph.tabStops = [NSTextTab(textAlignment: .natural, location: column)]

    let numbered = item.marker.first?.isNumber == true
    let piece = NSMutableAttributedString(
      string: item.marker + "\t",
      attributes: [
        .font: font, .foregroundColor: numbered ? style.mutedColor : color, .paragraphStyle: paragraph,
        .markdownMarker: true,
      ])

    piece.append(words(item.text, font: font, color: color, style: paragraph))

    return piece
  }

  // oxlint-disable-next-line visor/comments -- VoiceOver reads Unicode ballot boxes by name
  private static func spoken(_ marker: String) -> String {
    switch marker {
    case "☐": "Unchecked,"
    case "☑": "Checked,"
    case "◦": "•"
    default: marker
    }
  }

  private static func paragraphStyle(
    _ lineSpacing: CGFloat, indent: CGFloat = 0, hanging: CGFloat = 0
  ) -> NSMutableParagraphStyle {
    let style = NSMutableParagraphStyle()

    style.lineSpacing = lineSpacing
    style.firstLineHeadIndent = indent
    style.headIndent = hanging

    return style
  }

  private func append(_ piece: NSMutableAttributedString, spacing: CGFloat, as span: MarkdownSpan = MarkdownSpan()) {
    guard piece.length > 0 else { return }

    piece.addAttribute(.markdownBlock, value: span, range: NSRange(location: 0, length: piece.length))

    if built.length > 0 {
      let last = built.attributes(at: built.length - 1, effectiveRange: nil)

      built.append(
        NSAttributedString(string: "\n", attributes: last.filter { $0.key == .font || $0.key == .paragraphStyle }))
    }

    if spacing > 0, let paragraph = piece.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle,
      let spaced = paragraph.mutableCopy() as? NSMutableParagraphStyle
    {
      let line = (piece.string as NSString).paragraphRange(for: NSRange(location: 0, length: 0))

      spaced.paragraphSpacingBefore = spacing
      piece.addAttribute(.paragraphStyle, value: spaced, range: line)
    }

    built.append(piece)
  }

  private func words(
    _ line: String, font: PlatformFont, color: ProseColor, style paragraph: NSParagraphStyle
  ) -> NSMutableAttributedString {
    Self.words(line, font: font, color: color, paragraph: paragraph, commits: commits, style: style)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI fonts do not bridge to UIKit/AppKit fonts
  static func words(
    _ line: String, font: PlatformFont, color: ProseColor, paragraph: NSParagraphStyle, commits: [String: String],
    style: MarkdownStyle
  ) -> NSMutableAttributedString {
    if commits.isEmpty && MarkdownText.isPlainInline(line) {
      return NSMutableAttributedString(
        string: line, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: paragraph])
    }

    let text = MarkdownText.inline(line, commits: commits, style: style)
    let result = NSMutableAttributedString()

    for run in text.runs {
      let intent = run.inlinePresentationIntent ?? []
      let shown = run[AttributeScopes.SwiftUIAttributes.ForegroundColorAttribute.self]
      let marked = run[AttributeScopes.SwiftUIAttributes.BackgroundColorAttribute.self]
      let runFont =
        marked != nil
        ? style.monoFont
        : ProseLook.styled(font, bold: intent.contains(.stronglyEmphasized), italic: intent.contains(.emphasized))

      var attributes: [NSAttributedString.Key: Any] = [
        .font: runFont,
        .foregroundColor: shown.map { ProseColor($0) } ?? color,
        .paragraphStyle: paragraph,
      ]

      if let marked { attributes[.backgroundColor] = ProseColor(marked) }

      if intent.contains(.strikethrough) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }

      if let link = run.link { attributes[.link] = link }

      result.append(NSAttributedString(string: String(text[run.range].characters), attributes: attributes))
    }

    return result
  }
}
