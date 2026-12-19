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

  func detailSheet<Content: View>(
    isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content
  )
    -> some View
  {
    #if os(macOS)
      detailSheet(
        item: Binding(
          get: { isPresented.wrappedValue ? Presented.shown : nil }, set: { isPresented.wrappedValue = $0 != nil })
      ) { _ in content() }
    #else
      sheet(isPresented: isPresented, content: content)
    #endif
  }

  func detailChrome(_ title: String) -> some View { modifier(DetailChrome(title: title)) }
}

#if os(macOS)
  private enum Presented: Identifiable {
    case shown

    var id: Self { self }
  }
#endif

struct DetailDismiss: DynamicProperty {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.closeDrawer) private var closeDrawer

  func callAsFunction() {
    if let closeDrawer { closeDrawer() } else { dismiss() }
  }
}

private struct DetailChrome: ViewModifier {
  let title: String
  @Environment(\.dismiss) private var dismiss

  func body(content: Content) -> some View {
    #if os(macOS)
      DrawerPage(title) { content }
    #else
      NavigationStack {
        content
          .navigationTitle(title)
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          }
      }
      .drawer()
    #endif
  }
}
