import SwiftUI

extension View {
  func edgeFades() -> some View { modifier(EdgeFades()) }
}

private struct EdgeFades: ViewModifier {
  @State private var edges = FadedEdges()

  func body(content: Content) -> some View {
    content
      .onScrollGeometryChange(for: FadedEdges.self, of: FadedEdges.init) { _, next in edges = next }
      .mask {
        VStack(spacing: 0) {
          LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
            .frame(height: edges.top ? Space.lg : 0)
          Color.black
          LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
            .frame(height: edges.bottom ? Space.lg : 0)
        }
      }
  }
}

private struct FadedEdges: Equatable {
  var top = false
  var bottom = false

  init() {}

  init(_ geometry: ScrollGeometry) {
    let offset = geometry.contentOffset.y + geometry.contentInsets.top
    let below =
      geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom
      - geometry.containerSize.height - offset

    top = offset > 0.5
    bottom = below > 0.5
  }
}
