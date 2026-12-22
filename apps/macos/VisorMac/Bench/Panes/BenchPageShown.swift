#if DEBUG
  import AppKit
  import VisorKit
  import WebKit

  extension BenchWindow {
    // oxlint-disable-next-line visor/comments -- SwiftUI keeps the views of a page at opacity 0 in the window
    /// Whether `view` can be seen: SwiftUI keeps a page at opacity 0 in the window, under a layer that is see-through.
    static func sees(_ view: NSView) -> Bool {
      guard !view.isHiddenOrHasHiddenAncestor, !view.visibleRect.isEmpty else { return false }

      let views = sequence(first: view, next: \.superview)
      let layers = sequence(first: view.layer ?? view.superview?.layer, next: { $0?.superlayer }).prefix { $0 != nil }

      return views.allSatisfy { $0.alphaValue > 0.01 }
        && layers.allSatisfy { $0.map { !$0.isHidden && $0.opacity > 0.01 } ?? true }
    }

    /// Whether `area` of the window shows a page: a list, a web page or a terminal over at least a tenth of it.
    static func showsPage(in area: CGRect, of window: NSWindow) -> Bool {
      views(under: window.contentView).contains { (view: NSView) in
        guard view is NSScrollView || view is WKWebView || view is TerminalCanvas else { return false }

        let shown = view.convert(view.visibleRect, to: nil).intersection(area)

        return !shown.isNull && shown.width * shown.height > area.width * area.height / 10 && sees(view)
      }
    }
  }

  extension BenchScript {
    /// Whether the pane with the keys shows its page, or the window its one page.
    func showsFocusedPage() -> Bool {
      BenchWindow.showsPage(in: pageArea(of: PaneStore.shared.shown.focused), of: window)
    }

    func showsEveryPane() -> Bool {
      PaneStore.shared.shown.panes.allSatisfy { BenchWindow.showsPage(in: pageArea(of: $0), of: window) }
    }

    /// Where a pane, or with only one the window's page, is in window coordinates.
    func pageArea(of pane: PaneID) -> CGRect {
      let store = PaneStore.shared

      if store.chrome { return store.canvas?.screenFrame(of: pane).map(window.convertFromScreen) ?? .zero }

      return CGRect(
        x: store.area.minX, y: (window.contentView?.bounds.height ?? 0) - store.area.maxY, width: store.area.width,
        height: store.area.height)
    }
  }
#endif
