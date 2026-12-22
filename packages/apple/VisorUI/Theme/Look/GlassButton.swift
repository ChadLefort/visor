import SwiftUI

extension View {
  #if os(macOS)
    func glassButton(prominent: Bool = false) -> some View { modifier(GlassButton(prominent: prominent)) }
  #else
    @ViewBuilder func glassButton(prominent: Bool = false) -> some View {
      if prominent { buttonStyle(.glassProminent) } else { buttonStyle(.glass) }
    }
  #endif
}

#if os(macOS)
  private struct GlassButton: ViewModifier {
    let prominent: Bool
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let level = GlassLook.shared.level.drawn(plain: plain)

      switch (level, prominent) {
      case (.solid, true): content.buttonStyle(.borderedProminent)
      case (_, true): content.buttonStyle(.glassProminent)
      case (.regular, false): content.buttonStyle(.glass)
      case (.clear, false): content.buttonStyle(.glass(.clear))
      case (.solid, false): content.buttonStyle(.bordered)
      }
    }
  }
#endif
