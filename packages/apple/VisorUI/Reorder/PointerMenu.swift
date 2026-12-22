import SwiftUI

// oxlint-disable-next-line visor/comments -- a pointer can't trigger SwiftUI swipe actions
// A pointer can't reach a row's swipe actions.
extension View {
  @ViewBuilder
  func pointerMenu<Items: View>(@ViewBuilder _ items: @escaping () -> Items) -> some View {
    #if canImport(UIKit)
      self
    #else
      itemActions(items)
    #endif
  }

  @ViewBuilder
  func pressMenu<Items: View, Preview: View>(
    @ViewBuilder _ items: @escaping () -> Items, @ViewBuilder preview: @escaping () -> Preview
  ) -> some View {
    #if canImport(UIKit)
      contextMenu(menuItems: items) {
        preview().padding(16).frame(width: 320, alignment: .leading).background(Palette.panel)
      }
    #else
      itemActions(items, preview: preview)
    #endif
  }
}

struct PointerItems<Items: View>: View {
  @ViewBuilder let items: Items

  var body: some View {
    #if !canImport(UIKit)
      items
    #endif
  }
}
