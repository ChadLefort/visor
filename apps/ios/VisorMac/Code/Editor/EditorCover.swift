#if DEBUG
  import AppKit
  import WebKit

  extension WKWebView {
    /// What the Code dump says covers or hides the page: the view a click in its middle reaches, the views between
    /// it and its window that hide or fade it, and whether a history swipe's stage shows over it.
    var cover: String {
      let center = convert(CGPoint(x: bounds.midX, y: bounds.midY), to: nil)
      let hit = window?.contentView?.superview?.hitTest(center)
      let top =
        hit.map { $0 === self || $0.isDescendant(of: self) ? "web" : String(describing: type(of: $0)) } ?? "none"
      var faded: [String] = []
      var view: NSView? = self

      while let shown = view {
        let opacity = (shown.layer?.presentation() ?? shown.layer)?.opacity ?? 1

        if shown.isHidden || shown.alphaValue < 0.99 || opacity < 0.99 {
          faded.append("\(type(of: shown))(hidden \(shown.isHidden) alpha \(shown.alphaValue) layer \(opacity))")
        }

        view = shown.superview
      }

      return
        "top=\(top) faded=\(faded.isEmpty ? "none" : faded.joined(separator: ",")) stage=\(HistorySwipe.shared.covering)"
    }
  }
#endif
