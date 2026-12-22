import SwiftUI
import VisorKit

struct GitPageDrawer {
  let isPresented: Binding<Bool>
  let content: () -> AnyView
}

extension EnvironmentValues {
  @Entry var gitPageDrawer: GitPageDrawer?
}

extension View {
  func gitPageDrawer(_ drawer: GitPageDrawer?, beside sidebar: Double = 0) -> some View {
    modifier(ShownGitPageDrawer(drawer: drawer, sidebar: sidebar))
  }
}

private struct ShownGitPageDrawer: ViewModifier {
  let drawer: GitPageDrawer?
  let sidebar: Double
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.desktopLayout) private var layout
  @Environment(\.paneWidth) private var paneWidth

  func body(content: Content) -> some View {
    content.frame(minWidth: 0, maxWidth: .infinity).slidingDetailsDrawer(
      isPresented: drawer?.isPresented.wrappedValue ?? false,
      covering: paneWidth.map { $0 - sidebar < drawers.details.limits.min + layout.mainRoom } ?? false
    ) {
      drawer?.content()
    }
  }
}
