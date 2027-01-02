#if os(macOS)
  import SwiftUI

  struct QuietButtonStyle: ButtonStyle {
    var selected = false
    @State private var hovered = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
      let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)
      let lift = configuration.isPressed ? 0.1 : hovered ? 0.06 : 0

      configuration.label
        .foregroundStyle(selected || hovered ? Palette.text : Palette.muted)
        .background(selected ? Palette.active : Palette.text.opacity(lift), in: shape)
        .overlay { shape.strokeBorder(selected ? Palette.borderStrong : .clear) }
        .vimKeyboardRing(in: shape)
        .contentShape(shape)
        .opacity(enabled ? 1 : 0.5)
        .onHover { hovered = $0 }
        .animation(DeskMotion.hover, value: hovered)
    }
  }

  struct QuietIconLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
      configuration.icon.frame(width: ControlHeight.regular, height: ControlHeight.regular)
    }
  }
#endif
