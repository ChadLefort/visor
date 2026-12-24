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
}

final class DiffWebView: WKWebView, VimReadingTarget {
  weak var editor: EditorBridge?

  func read(_ motion: VimMotion, count: Int) -> Bool {
    switch motion {
    case .left, .right, .center: return false
    default: editor?.scroll(by: motion, count: count)
    }

    return editor != nil
  }
}
