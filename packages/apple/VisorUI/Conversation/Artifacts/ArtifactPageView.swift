import WebKit

class ArtifactPageView: WKWebView {
  #if os(macOS)
    var refusedMenuItems: Set<String> { ["WKMenuItemIdentifierReload"] }

    // oxlint-disable-next-line visor/comments -- WebKit reports a reload from its menu as it reports one from the page's script
    // A page can't load itself again, and WebKit doesn't say who asked, so the item would do nothing.
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
      super.willOpenMenu(menu, with: event)

      var last: NSMenuItem?

      for item in menu.items {
        if refusedMenuItems.contains(item.identifier?.rawValue ?? "")
          || (item.isSeparatorItem && last?.isSeparatorItem != false)
        {
          menu.removeItem(item)
        } else {
          last = item
        }
      }

      if let last, last.isSeparatorItem { menu.removeItem(last) }
    }
  #endif
}
