import SwiftUI

extension EnvironmentValues {
  @Entry var placeBehind = false
}

extension View {
  // oxlint-disable-next-line visor/comments -- the Mac's places share one NavigationStack, where any page still built can push
  /// Pushes a page for an item. The Mac keeps places it left built behind the shown one, and a page one of them pushed
  /// would cover the place opened next, so it's pushed again only once its place is back.
  func pushesPage<Item: Hashable>(
    for item: Binding<Item?>, @ViewBuilder page: @escaping (Item) -> some View
  )
    -> some View
  {
    modifier(PushedPage(item: item, page: page))
  }
}

private struct PushedPage<Item: Hashable, Page: View>: ViewModifier {
  @Binding var item: Item?
  let page: (Item) -> Page
  @Environment(\.placeBehind) private var behind

  func body(content: Content) -> some View {
    content.navigationDestination(
      item: Binding {
        behind ? nil : item
      } set: {
        if !behind { item = $0 }
      },
      destination: page)
  }
}
