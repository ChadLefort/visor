import SwiftUI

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

extension View {
  func detailChrome(_ title: String) -> some View { modifier(DetailChrome(title: title)) }
}
