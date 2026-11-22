import SwiftUI

extension View {
  /// The palette's button in a screen's toolbar, so it's a tap away everywhere.
  func paletteButton() -> some View { modifier(PaletteButton()) }
}

private struct PaletteButton: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.toolbar {
      // Its own glass, apart from a screen's own buttons, so neither crowds the other.
      ToolbarSpacer(.fixed, placement: .topBarTrailing)
      ToolbarItem(placement: .topBarTrailing) {
        Button("Go to", systemImage: "magnifyingglass") { app.paletteOpen = true }
          .accessibilityIdentifier("palette")
      }
    }
  }
}
