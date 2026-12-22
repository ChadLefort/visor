#if os(macOS)
  import SwiftUI
  import VisorKit

  struct HintBubble: View {
    let tip: HintTip

    var body: some View {
      let look = HintLook.shared
      let shape = RoundedRectangle(cornerRadius: look.radius, style: .continuous)

      HStack(spacing: Space.xs) {
        Text(tip.label)
          .font(.system(size: look.fontSize))
          .foregroundStyle(Palette.text)
          .lineLimit(4)
          .fixedSize(horizontal: false, vertical: true)

        if let keys = tip.keys { KeyCap(text: keys) }
      }
      .padding(.horizontal, look.paddingX)
      .padding(.vertical, look.paddingY)
      .background(Palette.named("sidebar"), in: shape)
      .overlay { shape.strokeBorder(Palette.border) }
    }
  }
#endif
