import SwiftUI

extension EnvironmentValues {
  @Entry var placeBehind = false
}

extension View {
  // oxlint-disable-next-line visor/comments -- the Mac keeps places it left built, and a page one pushes would cover the next place, so it's pushed once its place is back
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
