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

    // oxlint-disable-next-line visor/comments -- WebKit and Metal draw a page outside the app's own layers
    /// Whether `area` of the window shows a page: a web page or a terminal in it, or more than a few things drawn.
    static func showsPage(in area: CGRect, of window: NSWindow) -> Bool {
      guard let content = window.contentView, let root = content.layer else { return false }

      let hosted = views(under: content).contains { (view: NSView) in
        (view is WKWebView || view is TerminalCanvas) && sees(view)
          && area.contains(view.convert(view.visibleRect, to: nil).insetBy(dx: 2, dy: 2))
      }

      return hosted || drawn(in: content.convertToLayer(content.convert(area, from: nil)), under: root, of: root) >= 5
    }

    /// How many layers with a picture of their own lie in `area`, counted only as far as five.
    private static func drawn(in area: CGRect, under layer: CALayer, of root: CALayer) -> Int {
      guard !layer.isHidden, layer.opacity > 0.01 else { return 0 }

      let own = layer.contents != nil && area.contains(layer.convert(layer.bounds, to: root)) ? 1 : 0

      return (layer.sublayers ?? []).reduce(own) { count, inner in
        count >= 5 ? count : count + drawn(in: area, under: inner, of: root)
      }
    }
  }

  extension BenchScript {
    /// Whether the pane with the keys shows its page, or the window its one page.
    func showsFocusedPage() -> Bool { showsPage(of: PaneStore.shared.shown.focused) }

    func showsEveryPane() -> Bool { PaneStore.shared.shown.panes.allSatisfy(showsPage) }

    /// Whether `pane` draws the page its tab names: a chat's transcript for a chat, and none for any other page, as
    /// the chat just left can stay on screen.
    private func showsPage(of pane: PaneID) -> Bool {
      let store = PaneStore.shared
      let navigation = (store.models[pane] ?? store.docked).navigation
      let area = pageArea(of: pane)
      let chat = BenchWindow.transcripts(in: window, short: true).contains { list in
        let frame = list.convert(list.bounds, to: nil)

        return area.contains(CGPoint(x: frame.midX, y: frame.midY))
      }

      if case .conversation? = navigation.paths[navigation.shown(among: app.tabs)]?.last { return chat }

      return !chat && BenchWindow.showsPage(in: area, of: window)
    }

    /// Where a pane's page is under its header, or with only one pane the window's page, in window coordinates.
    func pageArea(of pane: PaneID) -> CGRect {
      let store = PaneStore.shared

      if store.chrome {
        guard let frame = store.canvas?.screenFrame(of: pane).map(window.convertFromScreen) else { return .zero }

        return frame.divided(atDistance: PaneHeader.height, from: .maxYEdge).remainder
      }

      return CGRect(
        x: store.area.minX, y: (window.contentView?.bounds.height ?? 0) - store.area.maxY, width: store.area.width,
        height: store.area.height)
    }
  }
#endif
