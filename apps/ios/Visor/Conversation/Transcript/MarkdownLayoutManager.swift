import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

// oxlint-disable-next-line visor/comments -- TextKit paragraph styles can't draw a quote bar
/// A paragraph style can't draw the bar beside a quote.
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

    context.saveGState()
    context.setFillColor(color.cgColor)

    for index in 0..<count {
      let line = rects[index]
      let height = min(line.height, ProseLook.codeChipHeight)
      let chip = CGRect(x: line.minX - 4, y: line.midY - height / 2, width: line.width + 8, height: height)

      context.addPath(
        CGPath(
          roundedRect: chip, cornerWidth: ProseLook.codeRadius, cornerHeight: ProseLook.codeRadius, transform: nil))
    }

    context.fillPath()
    context.restoreGState()
  }

  override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
    super.drawBackground(forGlyphRange: glyphsToShow, at: origin)

    guard let storage = textStorage, let context = TranscriptPlatform.drawingContext else { return }

    let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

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
}
