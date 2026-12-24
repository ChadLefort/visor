import SwiftUI
import VisorKit
import WebKit

struct DiffReader: NSViewRepresentable {
  func makeNSView(context: Context) -> DiffReaderView { DiffReaderView() }

  func updateNSView(_ view: DiffReaderView, context: Context) {}
}

final class DiffReaderView: NSView, VimReadingTarget {
  override var acceptsFirstResponder: Bool { true }

  func read(_ motion: VimMotion, count: Int) -> Bool {
    enclosingScrollView.map { VimScroller.scroll($0, by: motion, count: count) } ?? false
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    takeCoveredKeys()
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)
    if next == nil { giveKeysBack() }
  }
}

final class DiffWebView: WKWebView {
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    takeCoveredKeys()
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)
    if next == nil { giveKeysBack() }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI leaves the keys with an AppKit view it fades out and disables
/// A diff covers its chat, whose hidden transcript would keep the keys.
extension NSView {
  fileprivate func takeCoveredKeys() {
    guard window != nil else { return }

    DispatchQueue.main.async { [weak self] in
      guard let self, let window, PaneFocus.isShown(enclosingScrollView ?? self) else { return }

      let focus = VimFocus.shared
      let holder = window.firstResponder as? NSView

      guard focus.area(of: holder, in: window) == focus.area(of: self, in: window),
        holder.map({ $0 is PanePageView || !PaneFocus.isShown($0) }) ?? true
      else { return }

      window.makeFirstResponder(self)
      focus.syncResponder(in: window)
    }
  }

  fileprivate func giveKeysBack() {
    guard let window, window.firstResponder === self, let area = VimFocus.shared.area(of: self, in: window) else {
      return
    }

    DispatchQueue.main.async { PaneFocus.focusReader(of: area, in: window) }
  }
}
