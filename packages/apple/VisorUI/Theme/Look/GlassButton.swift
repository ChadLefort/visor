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
    #if os(macOS)
      case (.solid, true): content.buttonStyle(.borderedProminent)
    #else
      case (.solid, true): content.buttonStyle(FilledButtonStyle())
    #endif
    case (_, true): content.buttonStyle(.glassProminent)
    case (.regular, false): content.buttonStyle(.glass)
    // oxlint-disable-next-line visor/comments -- on macOS .buttonBorder is rounder than the corners .glass draws
    #if os(macOS)
      case (.clear, false): content.buttonStyle(.glass(.clear))
      case (.solid, false): content.buttonStyle(.bordered)
    #else
      case (_, false): content.buttonStyle(EdgedButtonStyle(level: level))
    #endif
    }
  }
}

#if os(iOS)
  // oxlint-disable-next-line visor/comments -- iOS draws a disabled .borderedProminent nearly black in dark themes
  /// The filled button, and the plain raised one while it can't be pressed, which iOS alone would draw black.
  private struct FilledButtonStyle: PrimitiveButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
      if enabled {
        Button(configuration).buttonStyle(.borderedProminent)
      } else {
        Button(configuration).buttonStyle(EdgedButtonStyle(level: .solid))
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- iOS draws .bordered see-through, and .clear without an outline on white
  /// The system's glass button with an edge where its glass alone wouldn't show, over an opaque fill on Solid.
  private struct EdgedButtonStyle: PrimitiveButtonStyle {
    let level: GlassLevel
    @Environment(\.glassDepth) private var depth
    @Environment(\.colorScheme) private var scheme

    func makeBody(configuration: Configuration) -> some View {
      Button(configuration)
        .buttonStyle(.glass(level == .solid ? .identity : .clear))
        .background(level == .solid ? GlassLevel.solid(depth: depth + 1) : .clear, in: .buttonBorder)
        .overlay {
          if level == .solid || scheme == .light {
            ButtonBorderShape.buttonBorder.stroke(GlassLevel.edge(scheme)).allowsHitTesting(false)
          }
        }
    }
  }
#endif
