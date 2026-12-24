import AppKit
import VisorKit

final class TranscriptDocument: NSView, VimJumpingTarget {
  var laidOut: () -> Void = {}
  var pressed: () -> Void = {}
  var scrolled: (VimMotion, Int) -> Bool = { _, _ in false }
  var jumped: (Bool, Bool) -> Void = { _, _ in }

  func read(_ motion: VimMotion, count: Int) -> Bool { scrolled(motion, count) }

  func jump(forward: Bool, sections: Bool) { jumped(forward, sections) }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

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
