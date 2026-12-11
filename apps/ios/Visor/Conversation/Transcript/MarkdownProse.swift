import SwiftUI
import UIKit
import VisorKit

extension NSAttributedString.Key {
  nonisolated static let markdownQuote = NSAttributedString.Key("VisorMarkdownQuote")
  nonisolated static let markdownMarker = NSAttributedString.Key("VisorMarkdownMarker")
  nonisolated static let markdownBlock = NSAttributedString.Key("VisorMarkdownBlock")
}

nonisolated final class MarkdownSpan: NSObject {
  let heading: Bool
  let lead: String?

  init(heading: Bool = false, lead: String? = nil) {
    self.heading = heading
    self.lead = lead
  }
}

final class MarkdownRead {
  let blocks: [MarkdownBlock]
  let hashes: [String]
  private var drawn: (look: Look, pieces: [MarkdownPiece])?

  private struct Look: Hashable {
    let theme: VisorTheme
    let size: DynamicTypeSize
    let commits: [String: String]
  }

  private static let cache: NSCache<NSString, MarkdownRead> = {
    let cache = NSCache<NSString, MarkdownRead>()

    cache.countLimit = 180
    cache.totalCostLimit = 8 * 1024 * 1024
    NotificationCenter.default.addObserver(
      forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
    ) { _ in
      MainActor.assumeIsolated { MarkdownRead.cache.removeAllObjects() }
    }

    return cache
  }()

  private init(_ text: String) {
    blocks = MarkdownBlocks.read(text)
    hashes = CommitMentions.candidates(text)
  }

  static func of(_ text: String) -> MarkdownRead {
    if let read = cache.object(forKey: text as NSString) { return read }

    let read = MarkdownRead(text)

    cache.setObject(read, forKey: text as NSString, cost: max(256, text.utf8.count * 8))

    return read
  }

  func pieces(commits: [String: String], size: DynamicTypeSize) -> [MarkdownPiece] {
    let look = Look(
      theme: ThemeStore.shared.theme, size: size, commits: commits.filter { hashes.contains($0.key) })

    if let drawn, drawn.look == look { return drawn.pieces }

    let pieces = MarkdownPiece.pieces(blocks, commits: commits)

    drawn = (look, pieces)

    return pieces
  }
}

struct MarkdownPiece {
  enum Kind {
    case prose(NSAttributedString)
    case block(MarkdownBlock)
  }

  let kind: Kind
  let gap: CGFloat

  static func pieces(_ blocks: [MarkdownBlock], commits: [String: String]) -> [MarkdownPiece] {
    var pieces: [MarkdownPiece] = []
    var run: MarkdownProse?
    var previous: MarkdownBlock?

    for block in blocks {
      let gap = previous.map { MarkdownText.gap(after: $0, before: block) } ?? 0

      if MarkdownProse.holds(block), let run, let previous, !run.full {
        run.add(block, after: previous, gap: gap)
      } else {
        if let done = run { pieces.append(MarkdownPiece(kind: .prose(done.text), gap: done.gap)) }

        run = MarkdownProse.holds(block) ? MarkdownProse(block, gap: gap, commits: commits) : nil

        if run == nil { pieces.append(MarkdownPiece(kind: .block(block), gap: gap)) }
      }

      previous = block
    }

    if let run { pieces.append(MarkdownPiece(kind: .prose(run.text), gap: run.gap)) }

    return pieces
  }
}

final class MarkdownProse {
  static let bodySpacing: CGFloat = 5
  // oxlint-disable-next-line visor/comments
  // A text view that doesn't scroll lays out and draws its whole height at once, so a very long
  // reply splits into a few views rather than one several screens tall.
  private static let longest = 1500

  private static let monoFont =
    UIFont(name: Fonts.monoFace, size: 15) ?? .monospacedSystemFont(ofSize: 15, weight: .regular)

  let gap: CGFloat
  private let commits: [String: String]
  private let bodyFont: UIFont
  private let textColor: UIColor
  private let mutedColor: UIColor
  private let borderColor: UIColor
  private let built = NSMutableAttributedString()

  init(_ block: MarkdownBlock, gap: CGFloat, commits: [String: String]) {
    self.gap = gap
    self.commits = commits
    bodyFont = UIFont.systemFont(ofSize: MarkdownText.em(.body))
    textColor = Palette.ui("text")
    mutedColor = Palette.ui("muted")
    borderColor = Palette.ui("border")
    add(block, spacing: 0)
  }

  var text: NSAttributedString { NSAttributedString(attributedString: built) }
  var full: Bool { built.length >= Self.longest }

  static func holds(_ block: MarkdownBlock) -> Bool {
    switch block {
    case .paragraph, .heading, .list, .quote: true
    case .code, .table, .rule, .picture: false
    }
  }

  static func headingStyle(_ level: Int) -> UIFont.TextStyle { level == 1 ? .title3 : level == 2 ? .headline : .body }

  func add(_ block: MarkdownBlock, after previous: MarkdownBlock, gap: CGFloat) {
    let above: CGFloat = if case .heading = previous { 0 } else { Self.bodySpacing }

    add(block, spacing: max(0, gap - above))
  }

  private func add(_ block: MarkdownBlock, spacing: CGFloat) {
    switch block {
    case .paragraph(let line):
      append(words(line, font: bodyFont, color: textColor, style: Self.style(Self.bodySpacing)), spacing: spacing)
    case .heading(let level, let line):
      let font = UIFont.systemFont(ofSize: MarkdownText.em(Self.headingStyle(level)), weight: .semibold)

      append(
        words(line, font: font, color: textColor, style: Self.style(0)), spacing: spacing,
        as: MarkdownSpan(heading: true))
    case .quote(let quoted):
      let style = Self.style(Self.bodySpacing, indent: 14, hanging: 14)
      let piece = words(quoted, font: bodyFont, color: mutedColor, style: style)

      piece.addAttribute(.markdownQuote, value: borderColor, range: NSRange(location: 0, length: piece.length))
      append(piece, spacing: spacing)
    case .list(let items):
      for (index, item) in items.enumerated() {
        append(
          self.item(item, font: bodyFont, color: textColor), spacing: index == 0 ? spacing : 6 - Self.bodySpacing,
          as: MarkdownSpan(lead: Self.spoken(item.marker)))
      }
    case .code, .table, .rule, .picture:
      break
    }
  }

  private func item(_ item: MarkdownListItem, font: UIFont, color: UIColor) -> NSMutableAttributedString {
    let indent = CGFloat(item.depth) * 20 + 4
    let marker = (item.marker as NSString).size(withAttributes: [.font: font]).width.rounded(.up)
    let column = indent + max(14, marker) + 8
    let style = Self.style(Self.bodySpacing, indent: indent, hanging: column)

    style.tabStops = [NSTextTab(textAlignment: .natural, location: column)]

    let numbered = item.marker.first?.isNumber == true
    let piece = NSMutableAttributedString(
      string: item.marker + "\t",
      attributes: [
        .font: font, .foregroundColor: numbered ? mutedColor : color, .paragraphStyle: style,
        .markdownMarker: true,
      ])

    piece.append(words(item.text, font: font, color: color, style: style))

    return piece
  }

  // oxlint-disable-next-line visor/comments
  // VoiceOver reads a bullet as "bullet" but a ballot box by its Unicode name.
  private static func spoken(_ marker: String) -> String {
    switch marker {
    case "☐": "Unchecked,"
    case "☑": "Checked,"
    case "◦": "•"
    default: marker
    }
  }

  private static func style(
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

    if spacing > 0, let style = piece.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle,
      let spaced = style.mutableCopy() as? NSMutableParagraphStyle
    {
      let line = (piece.string as NSString).paragraphRange(for: NSRange(location: 0, length: 0))

      spaced.paragraphSpacingBefore = spacing
      piece.addAttribute(.paragraphStyle, value: spaced, range: line)
    }

    built.append(piece)
  }

  // oxlint-disable-next-line visor/comments
  // SwiftUI's fonts don't convert to UIKit's, so marked runs (code, commits) take the mono face here.
  private func words(_ line: String, font: UIFont, color: UIColor, style: NSParagraphStyle) -> NSMutableAttributedString
  {
    if commits.isEmpty && MarkdownText.isPlainInline(line) {
      return NSMutableAttributedString(
        string: line, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style])
    }

    let text = MarkdownText.inline(line, commits: commits)
    let result = NSMutableAttributedString()

    for run in text.runs {
      let intent = run.inlinePresentationIntent ?? []
      let shown = run[AttributeScopes.SwiftUIAttributes.ForegroundColorAttribute.self]
      let marked = run[AttributeScopes.SwiftUIAttributes.BackgroundColorAttribute.self]
      var traits: UIFontDescriptor.SymbolicTraits = []

      if intent.contains(.stronglyEmphasized) { traits.insert(.traitBold) }

      if intent.contains(.emphasized) { traits.insert(.traitItalic) }

      let runFont: UIFont =
        if marked != nil {
          Self.monoFont
        } else if traits.isEmpty {
          font
        } else {
          font.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: font.pointSize) } ?? font
        }

      var attributes: [NSAttributedString.Key: Any] = [
        .font: runFont,
        .foregroundColor: shown.map { UIColor($0) } ?? color,
        .paragraphStyle: style,
      ]

      if let marked { attributes[.backgroundColor] = UIColor(marked) }

      if intent.contains(.strikethrough) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }

      if let link = run.link { attributes[.link] = link }

      result.append(NSAttributedString(string: String(text[run.range].characters), attributes: attributes))
    }

    return result
  }
}
