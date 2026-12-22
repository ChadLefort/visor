import SwiftUI

extension View {
  func headerPlus() -> some View {
    labelStyle(.iconOnly)
      .font(.body.weight(.semibold))
      .foregroundStyle(Palette.accent)
      .frame(width: headerPlusSize, height: headerPlusSize)
      .background(Palette.panel, in: .circle)
      .buttonStyle(.plain)
  }
}
