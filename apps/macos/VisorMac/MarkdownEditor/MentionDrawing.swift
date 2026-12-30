import AppKit

extension NSTextView {
  // oxlint-disable-next-line visor/comments -- an NSTextView can't draw outside its container, not even from its layout manager, and chips on the first line reach above it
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
