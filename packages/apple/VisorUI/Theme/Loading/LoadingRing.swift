import SwiftUI
import VisorKit

struct LoadingRing: View {
  enum Size {
    case mini, small, regular, pull

    var diameter: CGFloat {
      switch self {
      case .mini: 12
      case .small: 16
      case .regular: 24
      case .pull: PullRefreshRules.shared.size
      }
    }
  }

  var size = Size.regular
  var tint = Palette.accent
  var progress: Double?
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window

  private let ring = LoadingRingRules.shared

  private var moving: Bool { progress == nil }
  private var turning: Bool { moving && window.visible }

  var body: some View {
    let diameter = size.diameter
    let line = max(ring.minLine, diameter * ring.lineShare)

    ZStack {
      Circle().strokeBorder(tint.opacity(ring.trackOpacity), lineWidth: line)

      Circle()
        .inset(by: line / 2)
        .trim(from: 0, to: progress.map { min(1, max(0, $0)) } ?? ring.arc)
        .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .keyframeAnimator(initialValue: 0.0, repeating: turning && !still) { arc, turn in
          arc.rotationEffect(.degrees(turn))
        } keyframes: { _ in
          LinearKeyframe(360, duration: ring.turn)
        }
        .keyframeAnimator(initialValue: 1.0, repeating: turning && still) { arc, shade in
          arc.opacity(shade)
        } keyframes: { _ in
          CubicKeyframe(ring.pulseOpacity, duration: ring.pulse)
          CubicKeyframe(1, duration: ring.pulse)
        }

      if diameter >= ring.lensFrom { lens(diameter: diameter) }
    }
    .frame(width: diameter, height: diameter)
    #if os(iOS)
      // oxlint-disable-next-line visor/comments -- iOS navigation bars lift dark neutral colors on their glass to white unless the view draws as one image
      .drawingGroup()
    #endif
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("In progress")
  }

  private func lens(diameter: CGFloat) -> some View {
    let lens = diameter * ring.lensShare
    let pupil = diameter * ring.pupilShare
    let lit = progress.map { $0 >= 1 } ?? true

    return Circle()
      .fill(MascotLayer.void)
      .strokeBorder(Color(hexString: ring.rim) ?? .gray, lineWidth: max(ring.minRim, diameter * ring.rimShare))
      .frame(width: lens, height: lens)
      .overlay {
        Circle()
          .fill(lit ? tint : tint.mix(with: .black, by: 0.5))
          .frame(width: pupil, height: pupil)
          .offset(x: still || !moving ? 0 : (lens - pupil) * ring.pupilReach)
          .keyframeAnimator(initialValue: 0.0, repeating: turning && !still) { pupil, turn in
            pupil.rotationEffect(.degrees(turn))
          } keyframes: { _ in
            LinearKeyframe(360, duration: ring.orbit)
          }
      }
  }
}

#Preview {
  HStack(spacing: 24) {
    LoadingRing(size: .mini)
    LoadingRing(size: .small)
    LoadingRing()
    LoadingRing(size: .pull, progress: 0.6)
    LoadingRing(size: .pull, progress: 1)
  }
  .padding()
  .background(Palette.bg)
}
