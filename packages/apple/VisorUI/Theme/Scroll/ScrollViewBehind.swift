#if os(macOS)
  import AppKit

  extension NSView {
    func scrollViewBehind() -> NSScrollView? {
      guard let root = window?.contentView else { return nil }

      let mine = convert(bounds, to: nil)

      guard !mine.isEmpty else { return nil }

      var best: (view: NSScrollView, area: CGFloat)?

      collect(in: root, inside: mine, best: &best)

      return best?.view
    }

    private func collect(in view: NSView, inside mine: CGRect, best: inout (view: NSScrollView, area: CGFloat)?) {
      if let scroll = view as? NSScrollView, !scroll.isHiddenOrHasHiddenAncestor {
        let box = scroll.convert(scroll.bounds, to: nil)
        let area = box.width * box.height

        if !box.isEmpty, mine.contains(CGPoint(x: box.midX, y: box.midY)), best.map({ area > $0.area }) ?? true {
          best = (scroll, area)
        }
      }

      for child in view.subviews where !child.isHidden { collect(in: child, inside: mine, best: &best) }
    }
  }
#endif
