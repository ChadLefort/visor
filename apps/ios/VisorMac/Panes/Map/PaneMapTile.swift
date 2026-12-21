import SwiftUI
import VisorKit

struct PaneMapTile: View {
  let number: Int
  let face: PaneFace
  let focused: Bool
  let selected: Bool
  var floating = false
  let go: () -> Void

  var body: some View {
    let shape = PaneLook.shape
    let detail = [face.kind, face.subtitle].compactMap(\.self).first { !$0.isEmpty }

    Button(action: go) {
      VStack(spacing: floating ? 6 : 10) {
        HStack(spacing: 6) {
          if floating { Image(systemName: "macwindow").font(.system(size: 13)) }

          Text(number, format: .number).font(.mono(floating ? 18 : 26, weight: .bold))
        }
        .foregroundStyle(focused ? Palette.accent : Palette.muted)

        HStack(spacing: 7) {
          PaneIcon(image: face.icon, size: 15).foregroundStyle(focused ? Palette.accent : Palette.muted)

          Text(face.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
        }

        if let detail, !floating { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.dim) }
      }
      .lineLimit(1)
      .padding(.horizontal, 10)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(focused ? Palette.accent.opacity(0.18) : Palette.panel.opacity(0.92), in: shape)
      .overlay { shape.strokeBorder(edge, lineWidth: focused ? 1.5 : 1) }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(
      ["Pane \(number)", face.title, floating ? "in its own window" : detail ?? ""].filter { !$0.isEmpty }
        .joined(separator: ", ")
    )
    .accessibilityAddTraits(focused ? .isSelected : [])
  }

  private var edge: Color {
    if focused { return Palette.accent }

    return Palette.text.opacity(selected ? 0.35 : 0.12)
  }
}
