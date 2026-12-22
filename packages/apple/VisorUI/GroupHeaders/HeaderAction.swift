import SwiftUI

nonisolated let headerPlusSize: CGFloat = 32

struct HeaderAction: Identifiable {
  let label: String
  let run: () -> Void

  var id: String { label }
}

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
