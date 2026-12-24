import AppKit

extension NSTextView {
  // oxlint-disable-next-line visor/comments -- an NSTextView draws nothing outside its container, not even from its layout manager
  /// Draws the chips around `text`: on the first line they reach above the container, where TextKit can't draw.
  func drawMentions(in dirty: NSRect, around text: () -> Void) {
    let mentions = (layoutManager as? MarkdownLayoutManager)?.mentions(at: textContainerOrigin, in: dirty) ?? []

    if let context = NSGraphicsContext.current?.cgContext {
      for mention in mentions { mention.chip.drawFill(in: mention.box, context) }
    }

    NSGraphicsContext.saveGraphicsState()
    text()
    NSGraphicsContext.restoreGraphicsState()

    for mention in mentions { mention.chip.drawContent(in: mention.box, baseline: mention.baseline) }
  }
}
