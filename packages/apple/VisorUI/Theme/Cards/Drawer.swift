import SwiftUI

extension View {
  func drawer(_ detents: Set<PresentationDetent> = [.medium, .large]) -> some View {
    modifier(Drawer(detents: detents))
  }
}

private struct Drawer: ViewModifier {
  let detents: Set<PresentationDetent>
  @State private var shown = false

  func body(content: Content) -> some View {
    content
      .drawerSize()
      .solidSheet()
      .presentationDetents(detents)
      .onAppear { shown = true }
      .sensoryFeedback(.impact(weight: .light), trigger: shown)
  }
}
