import AppKit
import WebKit

struct HistorySwipeTarget {
  let model: PaneModel
  let stage: HistorySwipeStageView
  let window: NSWindow
  let location: NSPoint

  // oxlint-disable-next-line visor/comments -- AppKit's hitTest takes a point in the superview's coordinates
  /// The content view is flipped and its superview isn't, so its own coordinates would test the point upside down.
  var hit: NSView? {
    window.contentView.flatMap { $0.hitTest($0.superview?.convert(location, from: nil) ?? location) }
  }

  // oxlint-disable-next-line visor/comments -- Safari scrolls sideways content to its edge before it swipes
  /// Whether the content under the pointer would scroll sideways in the swipe's direction, which it then does
  /// first, the way Safari lets a wide table or code block scroll before the page swipes.
  func scrollsAcross(back: Bool) -> Bool {
    guard window.contentView != nil else { return true }

    var view = hit

    while let next = view {
      if let terminal = next as? TerminalCanvas { return terminal.keepsSideScroll }

      // oxlint-disable-next-line visor/comments -- WebKit and Chromium views scroll inside themselves
      // A web page's own scrolling is out of AppKit's sight. Chromium's view takes text input itself, unlike a text
      // view.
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
