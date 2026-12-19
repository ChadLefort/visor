import SwiftUI

struct TalkPillStyle: ButtonStyle {
  enum Kind {
    case prominent, bordered, soft, end
  }

  var kind = Kind.soft
  var height: CGFloat = 36

  func makeBody(configuration: Configuration) -> some View {
    TalkPill(configuration: configuration, kind: kind, height: height)
  }
}

private struct TalkPill: View {
  let configuration: ButtonStyleConfiguration
  let kind: TalkPillStyle.Kind
  let height: CGFloat
  @Environment(\.isEnabled) private var enabled
  @State private var hovering = false

  var body: some View {
    let small = height < 32

    configuration.label
      .font(.system(size: small ? 12.5 : 13.5, weight: kind == .prominent || kind == .end ? .semibold : .regular))
      .foregroundStyle(foreground)
      .padding(.horizontal, small ? Space.sm : padding)
      .frame(height: height)
      .background(fill, in: .capsule)
      .overlay {
        if kind == .bordered { Capsule().strokeBorder(Palette.text.opacity(small ? 0.14 : 0.12)) }
      }
      .contentShape(.capsule)
      .opacity(enabled || kind == .prominent ? 1 : 0.45)
      .onHover { hovering = $0 }
  }

  private var padding: CGFloat {
    switch kind {
    case .end: 18
    case .bordered: 14
    case .prominent, .soft: Space.md
    }
  }

  private var foreground: Color {
    switch kind {
    case .prominent: enabled ? Palette.onAccent : Palette.dim
    case .end: Palette.red
    case .bordered, .soft: Palette.text
    }
  }

  private var fill: Color {
    let lift = configuration.isPressed ? 0.08 : hovering ? 0.04 : 0

    switch kind {
    case .prominent where !enabled: return Palette.text.opacity(0.08)
    case .prominent: return Palette.accent.opacity(configuration.isPressed ? 0.8 : hovering ? 0.9 : 1)
    case .end: return Palette.red.opacity(0.2 + lift)
    case .bordered: return Palette.text.opacity(0.05 + lift)
    case .soft: return Palette.text.opacity(0.08 + lift)
    }
  }
}
