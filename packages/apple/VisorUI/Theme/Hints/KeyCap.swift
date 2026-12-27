#if os(macOS)
  import SwiftUI

  struct KeyCap: View {
    let text: String
    var tint = Palette.muted

    var body: some View {
      Text(text)
        .font(.mono(.caption))
        .foregroundStyle(tint)
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, Space.xxs)
        .padding(.vertical, 1)
        .frame(minWidth: 22)
        .overlay { RoundedRectangle(cornerRadius: Space.xxs).strokeBorder(Palette.borderStrong) }
    }
  }
#endif
