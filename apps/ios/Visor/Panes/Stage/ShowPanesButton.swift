import SwiftUI

extension View {
  func showsPanesButton() -> some View { modifier(ShowPanesButton()) }
}

private struct ShowPanesButton: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.paneFills) private var fills

  func body(content: Content) -> some View {
    content.toolbar {
      if fills {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Show all panes", systemImage: "rectangle.split.1x2") { app.panes.showAll() }
            .accessibilityIdentifier("show-all-panes")
        }
      }
    }
  }
}
