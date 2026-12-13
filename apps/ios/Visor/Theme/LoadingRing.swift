import SwiftUI
import VisorKit

struct LoadingRing: View {
  enum Size {
    case mini, small, regular

    var diameter: CGFloat {
      switch self {
      case .mini: 12
      case .small: 16
      case .regular: 24
      }
    }
  }

  var size = Size.regular
  var tint = Palette.accent
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var turning = false

  var body: some View {
    let diameter = size.diameter
    let line = max(1.5, diameter / 9)

    ZStack {
      Circle().strokeBorder(tint.opacity(0.2), lineWidth: line)

      Circle()
        .inset(by: line / 2)
        .trim(from: 0, to: 0.25)
        .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
        .animation(
          still ? .easeInOut(duration: 1).repeatForever() : .linear(duration: 0.9).repeatForever(autoreverses: false)
        ) {
          $0.rotationEffect(.degrees(turning && !still ? 270 : -90)).opacity(turning && still ? 0.4 : 1)
        }

      if size != .mini { lens(diameter: diameter) }
    }
    .frame(width: diameter, height: diameter)
    .onAppear { turning = true }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("In progress")
  }

  private func lens(diameter: CGFloat) -> some View {
    let lens = diameter * 0.54
    let pupil = diameter * 0.2

    return Circle()
      .fill(MascotLayer.void)
      .strokeBorder(MascotLayer.rim, lineWidth: max(0.75, diameter / 32))
      .frame(width: lens, height: lens)
      .overlay {
        Circle()
          .fill(tint)
          .frame(width: pupil, height: pupil)
          .offset(x: still ? 0 : (lens - pupil) / 4)
          .animation(.linear(duration: 3).repeatForever(autoreverses: false)) {
            $0.rotationEffect(.degrees(turning && !still ? 360 : 0))
          }
      }
  }
}

#Preview {
  HStack(spacing: 24) {
    LoadingRing(size: .mini)
    LoadingRing(size: .small)
    LoadingRing()
  }
  .padding()
  .background(Palette.bg)
}
