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
    item: Binding<Item?>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping (Item) -> Content
  ) -> some View {
    #if os(macOS)
      modifier(DrawerPresenter(item: item, onDismiss: onDismiss, drawer: content))
    #else
      sheet(item: item, onDismiss: onDismiss, content: content)
    #endif
  }

  #if !os(macOS)
    func detailChrome(_ title: String) -> some View { modifier(DetailChrome(title: title)) }
  #endif
}

struct DetailDismiss: DynamicProperty {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.closeDrawer) private var closeDrawer

  func callAsFunction() {
    if let closeDrawer { closeDrawer() } else { dismiss() }
  }
}

#if !os(macOS)
  private struct DetailChrome: ViewModifier {
    let title: String
    @Environment(\.dismiss) private var dismiss

    func body(content: Content) -> some View {
      NavigationStack {
        content
          .navigationTitle(title)
          .inlineBarTitle()
          .barItems {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          }
      }
      .drawer()
    }
  }
#endif
