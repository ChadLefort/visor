import CoreText
import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

// oxlint-disable-next-line visor/comments -- TextKit paragraph styles can't draw quote bars or code-fence boxes
/// Draws quote bars, rounded inline code chips, code-fence boxes, and mention pills in TextKit.
nonisolated final class MarkdownLayoutManager: NSLayoutManager {
  override func fillBackgroundRectArray(
    _ rects: UnsafePointer<CGRect>, count: Int, forCharacterRange range: NSRange, color: ProseColor
  ) {
    // oxlint-disable-next-line visor/comments -- NSLayoutManager fills the selection through this call too
    // Only the text's own background attribute is a chip; the selection comes through here too and stays square.
    guard ProseLook.codeRadius > 0, let context = TranscriptPlatform.drawingContext, let storage = textStorage,
      range.location < storage.length,
      storage.attribute(.backgroundColor, at: range.location, effectiveRange: nil) as? ProseColor == color
    else {
      return super.fillBackgroundRectArray(rects, count: count, forCharacterRange: range, color: color)
    }

    let border = storage.attribute(.markdownCodeChipBorder, at: range.location, effectiveRange: nil) as? ProseColor

    context.saveGState()
    context.setFillColor(color.cgColor)

    for index in 0..<count {
      let line = rects[index]
      let height = min(line.height, max(ProseLook.codeChipHeight, line.height - 2))
      let chip = CGRect(x: line.minX - 3, y: line.midY - height / 2, width: line.width + 6, height: height)
      let path = CGPath(
        roundedRect: chip, cornerWidth: ProseLook.codeRadius, cornerHeight: ProseLook.codeRadius, transform: nil)

      context.addPath(path)
    }

    context.fillPath()

    if let border {
      context.setStrokeColor(border.cgColor)
      context.setLineWidth(1)

      for index in 0..<count {
        let line = rects[index]
        let height = min(line.height, max(ProseLook.codeChipHeight, line.height - 2))
        let chip = CGRect(x: line.minX - 3, y: line.midY - height / 2, width: line.width + 6, height: height)
          .insetBy(dx: 0.5, dy: 0.5)
        let path = CGPath(
          roundedRect: chip, cornerWidth: ProseLook.codeRadius, cornerHeight: ProseLook.codeRadius, transform: nil)

        context.addPath(path)
      }

      context.strokePath()
    }

    context.restoreGState()
  }

  override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
    if let storage = textStorage, let context = TranscriptPlatform.drawingContext {
      let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

      drawCodeBlocks(in: storage, characters: characters, origin: origin, context: context)
      drawMentions(in: storage, characters: characters, origin: origin, context: context)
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
      context.fill(CGRect(x: origin.x, y: origin.y + bar.minY, width: 3, height: max(0, bar.height - trailing)))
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

  private func drawMentions(
    in storage: NSTextStorage, characters: NSRange, origin: CGPoint, context: CGContext
  ) {
    guard let container = textContainers.first else { return }

    storage.enumerateAttribute(.markdownMention, in: characters) { value, range, _ in
      guard let color = value as? ProseColor else { return }

      let glyphs = glyphRange(forCharacterRange: range, actualCharacterRange: nil)

      guard glyphs.length > 0 else { return }

      let rect = boundingRect(forGlyphRange: glyphs, in: container)

      guard !rect.isNull, rect.width > 0 else { return }

      let pill = CGRect(
        x: origin.x + rect.minX - 3, y: origin.y + rect.minY + 1,
        width: rect.width + 6, height: max(0, rect.height - 2))
      let path = CGPath(roundedRect: pill, cornerWidth: 5, cornerHeight: 5, transform: nil)

      context.saveGState()
      context.setFillColor(color.cgColor)
      context.addPath(path)
      context.fillPath()
      context.restoreGState()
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
    var modified = false

    for index in 0..<count {
      let charIndex = charIndexes[index]

      guard charIndex >= 0, charIndex < length else { continue }

      if storage.attribute(.markdownHidden, at: charIndex, effectiveRange: nil) as? Bool == true
        || storage.attribute(.markdownSymbol, at: charIndex, effectiveRange: nil) is String
      {
        modified = true

        break
      }
    }

    guard modified else { return 0 }

    var mutableGlyphs = Array(UnsafeBufferPointer(start: glyphs, count: count))
    var mutableProps = Array(UnsafeBufferPointer(start: props, count: count))

    for index in 0..<count {
      let charIndex = charIndexes[index]

      guard charIndex >= 0, charIndex < length else { continue }

      if storage.attribute(.markdownHidden, at: charIndex, effectiveRange: nil) as? Bool == true {
        mutableProps[index] = .null
      } else if let symbol = storage.attribute(.markdownSymbol, at: charIndex, effectiveRange: nil) as? String,
        let utf16 = symbol.utf16.first
      {
        var codeUnit = utf16
        var replacement: CGGlyph = 0

        if CTFontGetGlyphsForCharacters(aFont as CTFont, &codeUnit, &replacement, 1), replacement != 0 {
          mutableGlyphs[index] = replacement
        }
      }
    }

    layoutManager.setGlyphs(
      mutableGlyphs, properties: mutableProps, characterIndexes: charIndexes, font: aFont,
      forGlyphRange: glyphRange)

    return count
  }
}
