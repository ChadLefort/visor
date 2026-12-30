import WebKit

class ArtifactPageView: WKWebView {
  #if os(macOS)
    var refusedMenuItems: Set<String> { ["WKMenuItemIdentifierReload"] }

    // oxlint-disable-next-line visor/comments -- WebKit reports a reload from its menu like one from the page's script, which is refused, so the item would do nothing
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
