import SwiftUI

extension View {
  func paletteButton() -> some View { modifier(PaletteButton()) }
}

private struct PaletteButton: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.toolbar {
      ToolbarSpacer(.fixed, placement: .topBarTrailing)
      ToolbarItem(placement: .topBarTrailing) {
        Button("Go to", systemImage: "magnifyingglass") { app.paletteOpen = true }
          .accessibilityIdentifier("palette")
      }
    }
  }
}
