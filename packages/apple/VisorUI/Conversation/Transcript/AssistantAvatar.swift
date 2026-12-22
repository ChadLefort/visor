import SwiftUI

struct AssistantAvatar: View {
  let size: CGFloat

  var body: some View {
    #if canImport(UIKit)
      StillMascot(size: size)
    #else
      let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

      TalkRowMark()
        .frame(width: size, height: size)
        .background(Palette.panel, in: shape)
        .overlay { shape.strokeBorder(Palette.border) }
    #endif
  }
}
