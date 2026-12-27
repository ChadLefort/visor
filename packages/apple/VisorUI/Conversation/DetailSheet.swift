import SwiftUI

extension EnvironmentValues {
  @Entry var closeDrawer: CloseDrawer? = nil
}

struct CloseDrawer: Equatable {
  let id: String
  let close: () -> Void

  func callAsFunction() { close() }

  static func == (left: Self, right: Self) -> Bool { left.id == right.id }
}

extension View {
  func detailSheet<Item: Identifiable, Content: View>(
    item: Binding<Item?>, @ViewBuilder content: @escaping (Item) -> Content
  ) -> some View {
    #if os(macOS)
      modifier(DrawerPresenter(item: item, drawer: content))
    #else
      sheet(item: item, content: content)
    #endif
  }
}

struct DetailDismiss: DynamicProperty {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.closeDrawer) private var closeDrawer

  func callAsFunction() {
    if let closeDrawer { closeDrawer() } else { dismiss() }
  }
}
