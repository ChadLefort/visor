import SwiftUI
import VisorKit

struct PaneMapTile: View {
  let number: Int
  let face: PaneFace
  let focused: Bool
  let selected: Bool
  var floating = false
  let go: () -> Void
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    let shape = PaneLook.shape
    let detail = [face.kind, face.subtitle].compactMap(\.self).first { !$0.isEmpty }
    let solid = plain ? 1.0 : 0.92

    Button(action: go) {
      VStack(spacing: floating ? 6 : 10) {
        HStack(spacing: 6) {
          if floating { Image(systemName: "macwindow").font(.system(size: 13)) }

          Text(number, format: .number).font(.mono(floating ? 18 : 26, weight: .bold))
        }
        .foregroundStyle(focused ? Palette.accent : Palette.muted)

        HStack(spacing: 7) {
          PaneIcon(image: face.icon, size: 15).foregroundStyle(focused ? Palette.accent : Palette.muted)

          Text(face.crumb.map { "\(face.title) › \($0)" } ?? face.title)
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Palette.text)
        }

        if let detail, !floating { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.dim) }
      }
      .lineLimit(1)
      .padding(.horizontal, 10)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(base(solid), in: shape)
      .overlay {
        if focused {
          shape.fill(Palette.accent.opacity(0.18))
        } else if selected {
          shape.fill(Palette.text.opacity(0.04))
        }
      }
      .overlay { shape.strokeBorder(edge, lineWidth: focused || selected ? 1.5 : 1) }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(
      ["Pane \(number)", face.title, floating ? "in its own window" : detail ?? ""].filter { !$0.isEmpty }
        .joined(separator: ", ")
    )
    .accessibilityAddTraits(focused ? .isSelected : [])
  }

  private func base(_ opacity: Double) -> Color {
    (focused ? Palette.bg.mix(with: .black, by: 0.15) : Palette.panel).opacity(opacity)
  }

  private var edge: Color {
    if focused { return Palette.accent }

    return Palette.text.opacity(selected ? 0.42 : 0.12)
  }
}
