import SwiftUI

extension View {
  func talkSurface(radius: CGFloat, tint: Double) -> some View {
    modifier(TalkSurface(radius: radius, tint: tint))
  }
}

private struct TalkSurface: ViewModifier {
  let radius: CGFloat
  let tint: Double
  @Environment(\.accessibilityReduceTransparency) private var plain

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: radius)
    let level = plain ? .solid : WindowLook.shared.glass

    content
      .background(Palette.panel.opacity(level == .solid ? 1 : tint), in: shape)
      .glassEffect(level == .clear ? .clear : level == .solid ? .identity : .regular, in: shape)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.12)) }
  }
}
