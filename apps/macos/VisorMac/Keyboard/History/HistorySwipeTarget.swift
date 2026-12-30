import AppKit
import WebKit

struct HistorySwipeTarget {
  let model: PaneModel
  let stage: HistorySwipeStageView
  let window: NSWindow
  let location: NSPoint

  // oxlint-disable-next-line visor/comments -- hitTest takes the superview's coordinates, and the content view is flipped while its superview isn't, so its own would test the point upside down
  var hit: NSView? {
    window.contentView.flatMap { $0.hitTest($0.superview?.convert(location, from: nil) ?? location) }
  }

  // oxlint-disable-next-line visor/comments -- as in Safari, a wide table or code block under the pointer scrolls to its edge before the page swipes
  func scrollsAcross(back: Bool) -> Bool {
    guard window.contentView != nil else { return true }

    var view = hit

    while let next = view {
      if let terminal = next as? TerminalCanvas { return terminal.keepsSideScroll }

      // oxlint-disable-next-line visor/comments -- WebKit and Chromium scroll inside themselves, out of AppKit's sight; Chromium's view is the one that takes text input without being an NSText
      if next is WKWebView || (next is any NSTextInputClient && !(next is NSText)) { return true }

      if let scroller = next as? NSScrollView, Self.scrolls(scroller, back: back) { return true }

      view = next.superview
    }

    return false
  }

  private static func scrolls(_ scroller: NSScrollView, back: Bool) -> Bool {
    guard scroller.accessibilityIdentifier() != "transcript", let document = scroller.documentView else { return false }

    let clip = scroller.contentView
    let shown = clip.bounds
    let insets = clip.contentInsets
    let width = document.frame.width

    guard width > shown.width - insets.left - insets.right + 4 else { return false }

    return back ? shown.minX > -insets.left + 0.5 : shown.maxX < width + insets.right - 0.5
  }
}
