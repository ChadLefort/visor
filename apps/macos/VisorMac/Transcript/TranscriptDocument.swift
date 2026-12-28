import AppKit
import VisorKit

final class TranscriptDocument: NSView, VimJumpingTarget {
  var laidOut: () -> Void = {}
  var pressed: () -> Void = {}
  var scrolled: (VimMotion, Int) -> Bool = { _, _ in false }
  var jumped: (Bool, Bool) -> Void = { _, _ in }
  var leaves: () -> Void = {}

  func read(_ motion: VimMotion, count: Int) -> Bool { scrolled(motion, count) }

  func jump(forward: Bool, sections: Bool) { jumped(forward, sections) }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    if window != nil, next == nil { leaves() }
  }

  override func layout() {
    super.layout()
    laidOut()
  }

  override func mouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    pressed()
    super.mouseDown(with: event)
  }
}

extension InlineWebView: VimJumpingTarget {
  private var transcript: TranscriptDocument? { scrollAround?.documentView as? TranscriptDocument }

  func read(_ motion: VimMotion, count: Int) -> Bool { transcript?.read(motion, count: count) == true }

  func jump(forward: Bool, sections: Bool) { transcript?.jump(forward: forward, sections: sections) }
}

final class TranscriptScrollView: NSScrollView {
  // oxlint-disable-next-line visor/comments -- AppKit walks every subview of a view that answers mouseDownCanMoveWindow during _resetDragMargins
  override var mouseDownCanMoveWindow: Bool { false }
}
