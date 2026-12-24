import AppKit
import SwiftUI
import VisorKit

enum MarkdownEditorMode: Equatable {
  case markdown
  case shell
  case plain
}

@MainActor
final class MarkdownLiveStyler {
  private struct Asked: Equatable {
    let text: String
    let selection: NSRange
    let mode: MarkdownEditorMode
    let theme: VisorTheme
    let baseSize: CGFloat
    let lineSpacing: CGFloat
    let commandToken: Bool
    let mentions: MentionSources
    let focused: Bool
  }

  private struct StateKey: Equatable {
    let text: String
    let mode: MarkdownEditorMode
    let theme: VisorTheme
    let baseSize: CGFloat
    let lineSpacing: CGFloat
    let commandToken: Bool
    let glyphs: Glyphs
  }

  private struct Glyphs: Equatable {
    var hidden: [NSRange] = []
    var chips: [FoundMention] = []
  }

  private var lastAsked: Asked?
  private var lastKey: StateKey?
  private var lastGlyphs = Glyphs()
  private var found: [FoundMention] = []
  private var parsedText = ""
  private var parsedDocument = MarkdownLiveDocument.parse("")

  func baseTypingAttributes(
    mode: MarkdownEditorMode, baseSize: CGFloat, lineSpacing: CGFloat
  ) -> [NSAttributedString.Key: Any] {
    let font = mode == .shell ? monoFont(size: baseSize - 1) : NSFont.systemFont(ofSize: baseSize)
    let paragraph = paragraphStyle(lineSpacing: lineSpacing)

    return [.font: font, .foregroundColor: NSColor(Palette.text), .paragraphStyle: paragraph]
  }

  func apply(
    to textView: NSTextView, mode: MarkdownEditorMode, baseSize: CGFloat, lineSpacing: CGFloat,
    commandToken: Bool, mentions: MentionSources
  ) {
    guard let storage = textView.textStorage else { return }

    let text = storage.string
    let selection = textView.selectedRange()
    let theme = ThemeStore.shared.theme
    let asked = Asked(
      text: text, selection: selection, mode: mode, theme: theme, baseSize: baseSize, lineSpacing: lineSpacing,
      commandToken: commandToken, mentions: mentions, focused: textView.window?.firstResponder === textView)

    guard asked != lastAsked else { return }

    let isCommand = commandToken && mode == .markdown && SlashMatching.isQuery(text)

    if mode != .markdown || isCommand {
      found = []
    } else if text != lastAsked?.text || mentions != lastAsked?.mentions || mode != lastAsked?.mode {
      found = mentions.find(in: text)
    }

    lastAsked = asked

    if mode == .markdown, !isCommand, text != parsedText {
      parsedText = text
      parsedDocument = MarkdownLiveDocument.parse(text)
    }

    // As on the web, a mention shows as typed while the caret is on it, and as its chip in a field left alone.
    let chips = found.filter { !asked.focused || !MarkdownLiveDocument.touching(selection, range: $0.range) }
    let glyphs = Glyphs(
      hidden: computeGlyphMask(text: text, mode: mode, isCommand: isCommand, selection: selection), chips: chips)
    let key = StateKey(
      text: text, mode: mode, theme: theme, baseSize: baseSize, lineSpacing: lineSpacing,
      commandToken: isCommand, glyphs: glyphs)

    textView.typingAttributes = baseTypingAttributes(mode: mode, baseSize: baseSize, lineSpacing: lineSpacing)

    guard key != lastKey else { return }

    lastKey = key

    let full = NSRange(location: 0, length: storage.length)

    guard full.length > 0 else {
      lastGlyphs = Glyphs()

      return
    }

    let baseFont = mode == .shell ? monoFont(size: baseSize - 1) : NSFont.systemFont(ofSize: baseSize)
    let baseParagraph = paragraphStyle(lineSpacing: lineSpacing)

    storage.beginEditing()
    storage.setAttributes(
      [.font: baseFont, .foregroundColor: NSColor(Palette.text), .paragraphStyle: baseParagraph], range: full)

    if isCommand {
      storage.addAttributes(
        [.font: monoFont(size: baseSize), .foregroundColor: NSColor(Palette.accent)], range: full)
    } else if mode == .shell {
      applyCodeTokens(CodeTokenizer.tokenize(text, language: "bash"), offset: 0, to: storage)
    } else if mode == .markdown {
      applyMarkdown(
        document: parsedDocument, text: text, selection: selection, baseSize: baseSize,
        lineSpacing: lineSpacing, to: storage)

      for chip in chips { storage.drawChip(for: chip) }
    }

    storage.endEditing()

    if glyphs != lastGlyphs, let layoutManager = textView.layoutManager {
      lastGlyphs = glyphs
      layoutManager.invalidateGlyphs(forCharacterRange: full, changeInLength: 0, actualCharacterRange: nil)
      layoutManager.invalidateLayout(forCharacterRange: full, actualCharacterRange: nil)
      textView.needsDisplay = true
    } else {
      lastGlyphs = glyphs
    }
  }

  func holdsMention(_ range: NSRange) -> Bool {
    found.contains { NSIntersectionRange($0.range, range).length > 0 }
  }

  /// Where a click or drag lands: a chip is one thing to the pointer, so it never stops inside its hidden syntax.
  func landing(_ range: NSRange) -> NSRange {
    let chips = lastGlyphs.chips.map(\.range)
    let end = NSMaxRange(range)
    let inside = { (at: Int) in chips.first { at > $0.location && at < NSMaxRange($0) } }
    let upper = inside(end).map(NSMaxRange) ?? end
    let lower = range.length == 0 ? upper : inside(range.location)?.location ?? range.location

    return NSRange(location: lower, length: upper - lower)
  }

  private func computeGlyphMask(
    text: String, mode: MarkdownEditorMode, isCommand: Bool, selection: NSRange
  ) -> [NSRange] {
    guard mode == .markdown, !isCommand, !text.isEmpty else { return [] }

    var ranges: [NSRange] = []

    for heading in parsedDocument.headings where !MarkdownLiveDocument.touching(selection, range: heading.lineRange) {
      ranges.append(heading.markerRange)
    }

    for fence in parsedDocument.codeFences where !MarkdownLiveDocument.touching(selection, range: fence.blockRange) {
      ranges.append(fence.openMarker)
      if let info = fence.infoRange { ranges.append(info) }
      if let close = fence.closeMarker { ranges.append(close) }
    }

    for quote in parsedDocument.quotes where !MarkdownLiveDocument.touching(selection, range: quote.lineRange) {
      ranges.append(quote.markerRange)
    }

    for item in parsedDocument.listItems where !MarkdownLiveDocument.touching(selection, range: item.lineRange) {
      switch item.kind {
      case .bullet(let charRange):
        ranges.append(charRange)
      case .task(_, let boxRange, _):
        ranges.append(boxRange)
      case .ordered:
        break
      }
    }

    for span in parsedDocument.inlineSpans where !MarkdownLiveDocument.inside(selection, range: span.fullRange) {
      ranges.append(span.openMark)
      ranges.append(span.closeMark)
    }

    for link in parsedDocument.links where !MarkdownLiveDocument.inside(selection, range: link.fullRange) {
      ranges.append(link.openBracket)
      ranges.append(link.closeAndURL)
    }

    return ranges
  }

  private func applyMarkdown(
    document: MarkdownLiveDocument, text: String, selection: NSRange, baseSize: CGFloat, lineSpacing: CGFloat,
    to storage: NSTextStorage
  ) {
    let dim = NSColor(Palette.dim)
    let muted = NSColor(Palette.muted)

    applyHeadings(document.headings, selection: selection, baseSize: baseSize, dim: dim, to: storage)
    applyCodeFences(
      document.codeFences, text: text, selection: selection, baseSize: baseSize, lineSpacing: lineSpacing, dim: dim,
      to: storage)
    applyQuotes(document.quotes, selection: selection, lineSpacing: lineSpacing, dim: dim, muted: muted, to: storage)
    applyListItems(document.listItems, selection: selection, dim: dim, muted: muted, to: storage)
    applyInlineSpans(document.inlineSpans, selection: selection, baseSize: baseSize, dim: dim, to: storage)
    applyLinks(document.links, bareURLs: document.bareURLs, selection: selection, dim: dim, to: storage)
  }

  private func applyHeadings(
    _ headings: [MarkdownLiveDocument.Heading], selection: NSRange, baseSize: CGFloat, dim: NSColor,
    to storage: NSTextStorage
  ) {
    for heading in headings {
      let font = headingFont(level: heading.level, baseSize: baseSize)

      storage.addAttribute(.font, value: font, range: heading.lineRange)

      if MarkdownLiveDocument.touching(selection, range: heading.lineRange) {
        storage.addAttribute(.foregroundColor, value: dim, range: heading.markerRange)
      } else {
        storage.addAttribute(.markdownHidden, value: true, range: heading.markerRange)
      }
    }
  }

  private func applyCodeFences(
    _ fences: [MarkdownLiveDocument.CodeFence], text: String, selection: NSRange, baseSize: CGFloat,
    lineSpacing: CGFloat, dim: NSColor, to storage: NSTextStorage
  ) {
    let style = MarkdownCodeBlockStyle(fill: NSColor(Palette.bg), border: NSColor(Palette.borderSubtle))
    let font = monoFont(size: max(12, (baseSize * 0.875).rounded()))
    let paragraph = paragraphStyle(lineSpacing: lineSpacing, indent: 10, tailIndent: -10)
    let source = text as NSString

    for fence in fences {
      let editing = MarkdownLiveDocument.touching(selection, range: fence.blockRange)
      let boxRange = !editing && fence.bodyRange.length > 0 ? fence.bodyRange : fence.blockRange

      storage.addAttributes([.font: font, .paragraphStyle: paragraph], range: fence.blockRange)
      storage.addAttribute(.markdownCodeBlock, value: style, range: boxRange)

      if fence.bodyRange.length > 0 {
        let body = source.substring(with: fence.bodyRange)

        applyCodeTokens(
          CodeTokenizer.tokenize(body, language: fence.language), offset: fence.bodyRange.location, to: storage)
      }

      let markers = [fence.openMarker, fence.infoRange, fence.closeMarker].compactMap(\.self)
      let collapsedFont = NSFont.systemFont(ofSize: 4)
      let collapsedParagraph = paragraphStyle(lineSpacing: 0)

      for marker in markers {
        if editing {
          storage.addAttribute(.foregroundColor, value: dim, range: marker)
        } else {
          storage.addAttribute(.markdownHidden, value: true, range: marker)
          // oxlint-disable-next-line visor/comments -- a line is as tall as its line break's font, which the marker's range leaves out
          storage.addAttributes(
            [.font: collapsedFont, .paragraphStyle: collapsedParagraph], range: source.paragraphRange(for: marker))
        }
      }
    }
  }

  private func applyQuotes(
    _ quotes: [MarkdownLiveDocument.Quote], selection: NSRange, lineSpacing: CGFloat, dim: NSColor,
    muted: NSColor, to storage: NSTextStorage
  ) {
    let paragraph = paragraphStyle(lineSpacing: lineSpacing, indent: 14)

    for quote in quotes {
      let editing = MarkdownLiveDocument.touching(selection, range: quote.lineRange)
      let barRange = !editing && quote.contentRange.length > 0 ? quote.contentRange : quote.lineRange

      storage.addAttributes([.foregroundColor: muted, .paragraphStyle: paragraph], range: quote.lineRange)
      storage.addAttribute(.markdownQuote, value: dim, range: barRange)

      if editing {
        storage.addAttribute(.foregroundColor, value: dim, range: quote.markerRange)
      } else {
        storage.addAttribute(.markdownHidden, value: true, range: quote.markerRange)
      }
    }
  }

  private func applyListItems(
    _ items: [MarkdownLiveDocument.ListItem], selection: NSRange, dim: NSColor, muted: NSColor,
    to storage: NSTextStorage
  ) {
    let accent = NSColor(Palette.accent)

    for item in items {
      let onLine = MarkdownLiveDocument.touching(selection, range: item.lineRange)

      switch item.kind {
      case .bullet(let charRange):
        storage.addAttribute(.foregroundColor, value: muted, range: charRange)
        if !onLine { storage.addAttribute(.markdownSymbol, value: "•", range: charRange) }
      case .ordered:
        storage.addAttribute(.foregroundColor, value: muted, range: item.markerRange)
      case .task(let checked, let boxRange, let contentRange):
        if onLine {
          storage.addAttribute(.foregroundColor, value: checked ? accent : dim, range: boxRange)
        } else {
          let lead = NSRange(location: boxRange.location, length: 1)
          let rest = NSRange(location: boxRange.location + 1, length: max(0, boxRange.length - 1))
          let checkbox = MarkdownTaskCheckboxStyle(
            checked: checked, fill: accent, border: muted, check: NSColor(Palette.onAccent))

          storage.addAttributes(
            [.markdownSymbol: "□", .foregroundColor: NSColor.clear, .markdownTaskCheckbox: checkbox], range: lead)

          if rest.length > 0 { storage.addAttribute(.markdownHidden, value: true, range: rest) }
        }

        if checked, contentRange.length > 0 {
          storage.addAttributes(
            [.strikethroughStyle: NSUnderlineStyle.single.rawValue, .foregroundColor: muted], range: contentRange)
        }
      }
    }
  }

  private func padChip(from start: Int, to end: Int, in storage: NSTextStorage) {
    for last in [start - 1, end - 1] where last >= 0 {
      storage.addAttribute(.kern, value: ProseLook.codePad, range: NSRange(location: last, length: 1))
    }
  }

  private func applyInlineSpans(
    _ spans: [MarkdownLiveDocument.InlineSpan], selection: NSRange, baseSize: CGFloat, dim: NSColor,
    to storage: NSTextStorage
  ) {
    let codeFont = monoFont(size: max(12, (baseSize * 0.875).rounded()))
    let codeColor = NSColor(Palette.string)
    let codeFill = NSColor(Palette.bg)
    let codeBorder = NSColor(Palette.borderSubtle)

    for span in spans {
      let editing = MarkdownLiveDocument.inside(selection, range: span.fullRange)

      switch span.kind {
      case .bold:
        addFontTraits(bold: true, italic: false, range: span.contentRange, in: storage)
      case .italic:
        addFontTraits(bold: false, italic: true, range: span.contentRange, in: storage)
      case .boldItalic:
        addFontTraits(bold: true, italic: true, range: span.contentRange, in: storage)
      case .strikethrough:
        storage.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: span.contentRange)
      case .code:
        let chip = editing ? span.fullRange : span.contentRange

        storage.addAttributes([.font: codeFont, .foregroundColor: codeColor], range: span.fullRange)
        storage.addAttributes([.backgroundColor: codeFill, .markdownCodeChipBorder: codeBorder], range: chip)
        padChip(from: span.fullRange.location, to: NSMaxRange(chip), in: storage)
      }

      for marker in [span.openMark, span.closeMark] {
        if editing {
          storage.addAttribute(.foregroundColor, value: dim, range: marker)
        } else {
          storage.addAttribute(.markdownHidden, value: true, range: marker)
        }
      }
    }
  }

  private func applyLinks(
    _ links: [MarkdownLiveDocument.LinkSpan], bareURLs: [NSRange], selection: NSRange, dim: NSColor,
    to storage: NSTextStorage
  ) {
    let linkColor = NSColor(Palette.blue)

    for link in links {
      storage.addAttributes(
        [.foregroundColor: linkColor, .underlineStyle: NSUnderlineStyle.single.rawValue], range: link.labelRange)

      let editing = MarkdownLiveDocument.inside(selection, range: link.fullRange)

      for marker in [link.openBracket, link.closeAndURL] {
        if editing {
          storage.addAttribute(.foregroundColor, value: dim, range: marker)
        } else {
          storage.addAttribute(.markdownHidden, value: true, range: marker)
        }
      }
    }

    for url in bareURLs {
      storage.addAttributes(
        [.foregroundColor: linkColor, .underlineStyle: NSUnderlineStyle.single.rawValue], range: url)
    }
  }

  private func applyCodeTokens(_ tokens: [CodeToken], offset: Int, to storage: NSTextStorage) {
    for token in tokens {
      let range = NSRange(location: offset + token.range.location, length: token.range.length)

      guard NSMaxRange(range) <= storage.length else { continue }

      storage.addAttribute(.foregroundColor, value: color(for: token.role), range: range)
    }
  }

  private func color(for role: CodeToken.Role) -> NSColor {
    switch role {
    case .controlKeyword: NSColor(Palette.purple)
    case .keyword: NSColor(Palette.blue)
    case .string: NSColor(Palette.string)
    case .number: NSColor(Palette.green)
    case .comment: NSColor(Palette.dim)
    case .function: NSColor(Palette.yellow)
    case .variable: NSColor(Palette.cyan)
    case .type: NSColor(Palette.teal)
    }
  }

  private func addFontTraits(bold: Bool, italic: Bool, range: NSRange, in storage: NSTextStorage) {
    storage.enumerateAttribute(.font, in: range) { value, run, _ in
      guard let font = value as? NSFont else { return }

      storage.addAttribute(.font, value: ProseLook.styled(font, bold: bold, italic: italic), range: run)
    }
  }

  private func headingFont(level: Int, baseSize: CGFloat) -> NSFont {
    let delta: CGFloat =
      switch level {
      case 1: 5
      case 2: 3
      case 3: 1
      default: 0
      }

    return .systemFont(ofSize: baseSize + delta, weight: .semibold)
  }

  private func monoFont(size: CGFloat) -> NSFont {
    NSFont(name: Fonts.monoFace, size: size) ?? .monospacedSystemFont(ofSize: size, weight: .regular)
  }

  private func paragraphStyle(
    lineSpacing: CGFloat, indent: CGFloat = 0, tailIndent: CGFloat = 0
  ) -> NSMutableParagraphStyle {
    let style = NSMutableParagraphStyle()

    style.lineSpacing = lineSpacing
    style.firstLineHeadIndent = indent
    style.headIndent = indent
    style.tailIndent = tailIndent

    return style
  }
}
