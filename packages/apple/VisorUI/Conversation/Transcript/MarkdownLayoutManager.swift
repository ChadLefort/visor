import CoreText
import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

// oxlint-disable-next-line visor/comments -- TextKit paragraph styles can't draw quote bars or code-fence boxes
/// Draws quote bars, rounded inline code chips, code-fence boxes, and mention chips in TextKit.
nonisolated final class MarkdownLayoutManager: NSLayoutManager {
  override func fillBackgroundRectArray(
    _ rects: UnsafePointer<CGRect>, count: Int, forCharacterRange range: NSRange, color: ProseColor
  ) {
    // oxlint-disable-next-line visor/comments -- NSLayoutManager fills the selection through this call too
    // The text's own background is a chip, already drawn; the selection comes through here too and stays square.
    guard ProseLook.codeRadius > 0, let storage = textStorage, range.location < storage.length,
      storage.attribute(.backgroundColor, at: range.location, effectiveRange: nil) as? ProseColor == color
    else {
      return super.fillBackgroundRectArray(rects, count: count, forCharacterRange: range, color: color)
    }
  }

  // oxlint-disable-next-line visor/comments -- NSLayoutManager clips its own background fills to the text container
  /// Drawn here rather than as TextKit's background fill, which cuts a chip off at the text's edge.
  private func drawCodeChips(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, context: CGContext
  ) {
    guard ProseLook.codeRadius > 0 else { return }

    storage.enumerateAttribute(.backgroundColor, in: characters) { value, range, _ in
      guard let color = value as? ProseColor else { return }

      let border = storage.attribute(.markdownCodeChipBorder, at: range.location, effectiveRange: nil) as? ProseColor
      let chips = codeChips(range, in: storage, origin: origin)

      context.setFillColor(color.cgColor)
      for chip in chips { context.addPath(Self.chipPath(chip)) }
      context.fillPath()

      if let border {
        context.setStrokeColor(border.cgColor)
        context.setLineWidth(1)
        for chip in chips { context.addPath(Self.chipPath(chip.insetBy(dx: 0.5, dy: 0.5))) }
        context.strokePath()
      }
    }
  }

  private static func chipPath(_ chip: CGRect) -> CGPath {
    CGPath(roundedRect: chip, cornerWidth: ProseLook.codeRadius, cornerHeight: ProseLook.codeRadius, transform: nil)
  }

  // oxlint-disable-next-line visor/comments -- NSLayoutManager's background rects run to the edge of a line that wraps
  /// One chip per line round the code's own glyphs: the rects TextKit hands over reach the edge of a wrapped line.
  private func codeChips(_ range: NSRange, in storage: NSTextStorage, origin: CGPoint) -> [CGRect] {
    let code = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
    var chips: [CGRect] = []

    enumerateLineFragments(forGlyphRange: code) { line, _, container, glyphs, _ in
      var shown = NSIntersectionRange(glyphs, code)

      while shown.length > 0, self.isSpace(atGlyph: NSMaxRange(shown) - 1, in: storage) { shown.length -= 1 }

      guard shown.length > 0,
        let font = storage.attribute(
          .font, at: self.characterIndexForGlyph(at: shown.location), effectiveRange: nil) as? PlatformFont
      else { return }

      let text = self.boundingRect(forGlyphRange: shown, in: container)
      let baseline = line.minY + self.location(forGlyphAt: shown.location).y
      let middle = baseline - (font.ascender + font.descender) / 2

      chips.append(
        CGRect(
          x: origin.x + text.minX - ProseLook.codePad,
          y: origin.y + middle - ProseLook.codeChipHeight / 2,
          width: text.width + ProseLook.codePad, height: ProseLook.codeChipHeight))
    }

    return chips
  }

  private func isSpace(atGlyph glyph: Int, in storage: NSTextStorage) -> Bool {
    (storage.string as NSString).character(at: characterIndexForGlyph(at: glyph)) == 0x20
  }

  override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
    if let storage = textStorage, let context = TranscriptPlatform.drawingContext {
      let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

      drawCodeBlocks(in: storage, characters: characters, origin: origin, context: context)
      drawCodeChips(in: storage, characters: characters, origin: origin, context: context)
      eachMention(in: storage, characters: characters, origin: origin) { chip, box, _ in chip.drawFill(in: box, context)
      }
    }

    super.drawBackground(forGlyphRange: glyphsToShow, at: origin)

    guard let storage = textStorage, let context = TranscriptPlatform.drawingContext else { return }

    let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

    drawQuotes(in: storage, characters: characters, origin: origin, context: context)
    drawTaskCheckboxes(in: storage, characters: characters, origin: origin, context: context)
  }

  private func drawQuotes(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, context: CGContext
  ) {
    storage.enumerateAttribute(.markdownQuote, in: characters) { value, shown, _ in
      guard let color = value as? ProseColor else { return }

      var range = NSRange()

      _ = storage.attribute(
        .markdownQuote, at: shown.location, longestEffectiveRange: &range,
        in: NSRange(location: 0, length: storage.length))

      let glyphs = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
      let spacing =
        (storage.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle)?
        .lineSpacing ?? 0
      var bar = CGRect.null

      enumerateLineFragments(forGlyphRange: glyphs) { _, used, _, _, _ in bar = bar.union(used) }

      guard !bar.isNull else { return }

      let trailing = NSMaxRange(glyphs) < numberOfGlyphs ? spacing : 0

      context.setFillColor(color.cgColor)
      let left = origin.x + (textContainers.first?.lineFragmentPadding ?? 0)

      context.fill(CGRect(x: left, y: origin.y + bar.minY, width: 3, height: max(0, bar.height - trailing)))
    }
  }

  private func drawCodeBlocks(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, context: CGContext
  ) {
    var visited: Set<Int> = []

    storage.enumerateAttribute(.markdownCodeBlock, in: characters) { value, shown, _ in
      guard let style = value as? MarkdownCodeBlockStyle else { return }

      var range = NSRange()

      _ = storage.attribute(
        .markdownCodeBlock, at: shown.location, longestEffectiveRange: &range,
        in: NSRange(location: 0, length: storage.length))

      guard visited.insert(range.location).inserted else { return }

      let glyphs = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
      var box = CGRect.null

      enumerateLineFragments(forGlyphRange: glyphs) { rect, _, _, _, _ in box = box.union(rect) }

      guard !box.isNull else { return }

      let card = CGRect(
        x: origin.x + box.minX + 2, y: origin.y + box.minY - 4,
        width: max(0, box.width - 4), height: max(0, box.height + 6))
      let path = CGPath(roundedRect: card, cornerWidth: 6, cornerHeight: 6, transform: nil)

      context.saveGState()
      context.setFillColor(style.fill.cgColor)
      context.addPath(path)
      context.fillPath()
      context.setStrokeColor(style.border.cgColor)
      context.setLineWidth(1)
      context.addPath(
        CGPath(roundedRect: card.insetBy(dx: 0.5, dy: 0.5), cornerWidth: 6, cornerHeight: 6, transform: nil))
      context.strokePath()
      context.restoreGState()
    }
  }

  override func drawGlyphs(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
    super.drawGlyphs(forGlyphRange: glyphsToShow, at: origin)

    guard let storage = textStorage else { return }

    let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

    eachMention(in: storage, characters: characters, origin: origin) { chip, box, baseline in
      chip.drawContent(in: box, baseline: baseline)
    }
  }

  private func eachMention(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, draw: (MentionChip, CGRect, CGFloat) -> Void
  ) {
    let padding = textContainers.first?.lineFragmentPadding ?? 0

    storage.enumerateAttribute(.markdownMention, in: characters) { value, range, _ in
      guard let chip = value as? MentionChip else { return }

      let glyph = glyphIndexForCharacter(at: range.location)
      let line = lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
      let place = location(forGlyphAt: glyph)
      let baseline = origin.y + line.minY + place.y

      draw(
        chip, chip.box(left: origin.x + line.minX + place.x, baseline: baseline, room: line.width - padding * 2),
        baseline)
    }
  }

  private func drawTaskCheckboxes(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, context: CGContext
  ) {
    guard let container = textContainers.first else { return }

    storage.enumerateAttribute(.markdownTaskCheckbox, in: characters) { value, range, _ in
      guard let style = value as? MarkdownTaskCheckboxStyle else { return }

      let glyphs = glyphRange(forCharacterRange: range, actualCharacterRange: nil)

      guard glyphs.length > 0 else { return }

      let rect = boundingRect(forGlyphRange: glyphs, in: container)

      guard !rect.isNull, rect.width > 0 else { return }

      let side = min(13, max(10, min(rect.width, rect.height) - 2))
      let box = CGRect(
        x: origin.x + rect.midX - side / 2, y: origin.y + rect.midY - side / 2, width: side, height: side)
      let path = CGPath(roundedRect: box, cornerWidth: 3.5, cornerHeight: 3.5, transform: nil)

      context.saveGState()

      if style.checked {
        context.setFillColor(style.fill.cgColor)
        context.addPath(path)
        context.fillPath()
        context.setStrokeColor(style.check.cgColor)
        context.setLineWidth(1.6)
        context.setLineCap(.round)
        context.setLineJoin(.round)
        context.beginPath()
        context.move(to: CGPoint(x: box.minX + side * 0.24, y: box.midY + side * 0.02))
        context.addLine(to: CGPoint(x: box.minX + side * 0.44, y: box.midY + side * 0.24))
        context.addLine(to: CGPoint(x: box.minX + side * 0.78, y: box.minY + side * 0.28))
        context.strokePath()
      } else {
        context.setStrokeColor(style.border.cgColor)
        context.setLineWidth(1.3)
        context.addPath(
          CGPath(roundedRect: box.insetBy(dx: 0.65, dy: 0.65), cornerWidth: 3, cornerHeight: 3, transform: nil))
        context.strokePath()
      }

      context.restoreGState()
    }
  }
}

nonisolated final class MarkdownGlyphDelegate: NSObject, NSLayoutManagerDelegate {
  func layoutManager(
    _ layoutManager: NSLayoutManager,
    shouldGenerateGlyphs glyphs: UnsafePointer<CGGlyph>,
    properties props: UnsafePointer<NSLayoutManager.GlyphProperty>,
    characterIndexes charIndexes: UnsafePointer<Int>,
    font aFont: PlatformFont,
    forGlyphRange glyphRange: NSRange
  ) -> Int {
    guard let storage = layoutManager.textStorage, glyphRange.length > 0 else { return 0 }

    let count = glyphRange.length
    let length = storage.length
    var changed: (glyphs: [CGGlyph], properties: [NSLayoutManager.GlyphProperty])?
    var index = 0

    while index < count, charIndexes[index] >= 0, charIndexes[index] < length {
      var run = NSRange()
      let attributes = storage.attributes(at: charIndexes[index], effectiveRange: &run)
      let first = index

      while index < count, NSLocationInRange(charIndexes[index], run) { index += 1 }

      let property: NSLayoutManager.GlyphProperty? =
        attributes[.markdownHidden] as? Bool == true
        ? .null : attributes[.markdownMention] is MentionChip ? .controlCharacter : nil
      let symbol =
        property == nil ? (attributes[.markdownSymbol] as? String).flatMap { Self.glyph($0, in: aFont) } : nil

      guard property != nil || symbol != nil else { continue }

      var next =
        changed ?? (
          Array(UnsafeBufferPointer(start: glyphs, count: count)),
          Array(UnsafeBufferPointer(start: props, count: count))
        )

      for at in first..<index {
        if let property { next.properties[at] = property }

        if let symbol { next.glyphs[at] = symbol }
      }

      changed = next
    }

    guard let changed else { return 0 }

    layoutManager.setGlyphs(
      changed.glyphs, properties: changed.properties, characterIndexes: charIndexes, font: aFont,
      forGlyphRange: glyphRange)

    return count
  }

  private static func glyph(_ symbol: String, in font: PlatformFont) -> CGGlyph? {
    guard var codeUnit = symbol.utf16.first else { return nil }

    var glyph: CGGlyph = 0

    return CTFontGetGlyphsForCharacters(font as CTFont, &codeUnit, &glyph, 1) && glyph != 0 ? glyph : nil
  }

  func layoutManager(
    _ layoutManager: NSLayoutManager, shouldUse action: NSLayoutManager.ControlCharacterAction,
    forControlCharacterAt charIndex: Int
  ) -> NSLayoutManager.ControlCharacterAction {
    chip(at: charIndex, in: layoutManager) == nil ? action : .whitespace
  }

  func layoutManager(
    _ layoutManager: NSLayoutManager, boundingBoxForControlGlyphAt glyphIndex: Int,
    for textContainer: NSTextContainer, proposedLineFragment proposedRect: CGRect, glyphPosition: CGPoint,
    characterIndex charIndex: Int
  ) -> CGRect {
    let width = chip(at: charIndex, in: layoutManager)?.width ?? 0
    let room = proposedRect.width - textContainer.lineFragmentPadding * 2

    return CGRect(x: glyphPosition.x, y: 0, width: min(width, room), height: 1)
  }

  private func chip(at index: Int, in layoutManager: NSLayoutManager) -> MentionChip? {
    layoutManager.textStorage?.attribute(.markdownMention, at: index, effectiveRange: nil) as? MentionChip
  }
}
