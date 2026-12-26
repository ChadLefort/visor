import SwiftUI

extension EnvironmentValues {
  @Entry var phonePane: PhonePane?
}

extension View {
  func comesBack(on now: Route?, openedWith opened: Route?) -> some View {
    modifier(PaneReturn(now: now, opened: opened))
  }
}

private struct PaneReturn: ViewModifier {
  @Environment(\.phonePane) private var pane
  let now: Route?
  let opened: Route?

  func body(content: Content) -> some View {
    content.onChange(of: now, initial: true) {
      if let opened { pane?.turned[opened] = now }
    }
  }
}
