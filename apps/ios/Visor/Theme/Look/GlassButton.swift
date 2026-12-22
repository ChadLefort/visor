import SwiftUI

extension View {
  func glassButton(prominent: Bool = false) -> some View { modifier(GlassButton(prominent: prominent)) }
}

private struct GlassButton: ViewModifier {
  let prominent: Bool
  @Environment(\.accessibilityReduceTransparency) private var plain

  func body(content: Content) -> some View {
    let level = GlassLook.shared.level.drawn(plain: plain)

    switch (level, prominent) {
    case (.solid, true): content.buttonStyle(.borderedProminent)
    case (_, true): content.buttonStyle(.glassProminent)
    #if os(iOS)
      case (.regular, false): content.buttonStyle(.glass)
    #endif
    case (_, false): content.buttonStyle(EdgedButtonStyle(level: level))
    }
  }
}

// oxlint-disable-next-line visor/comments -- .bordered draws a see-through grey, and glass on a white sheet has no outline
/// The system's glass button with an edge where its glass alone wouldn't show, over an opaque fill on Solid.
private struct EdgedButtonStyle: PrimitiveButtonStyle {
  let level: GlassLevel
  @Environment(\.glassDepth) private var depth
  @Environment(\.colorScheme) private var scheme

  func makeBody(configuration: Configuration) -> some View {
    Button(configuration)
      .buttonStyle(.glass(glass))
      .background(level == .solid ? GlassLevel.solid(depth: depth + 1) : .clear, in: .buttonBorder)
      .overlay {
        if level == .solid || scheme == .light {
          ButtonBorderShape.buttonBorder.stroke(GlassLevel.edge(scheme)).allowsHitTesting(false)
        }
      }
  }

  private var glass: Glass {
    switch level {
    case .clear: .clear
    case .regular: .regular
    case .solid: .identity
    }
  }
}
