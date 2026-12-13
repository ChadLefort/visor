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
  @State private var turning = false

  private let ring = LoadingRingRules.shared

  private var spinning: Bool { turning && !still && progress == nil }

  var body: some View {
    let diameter = size.diameter
    let line = max(ring.minLine, diameter * ring.lineShare)

    ZStack {
      Circle().strokeBorder(tint.opacity(ring.trackOpacity), lineWidth: line)

      Circle()
        .inset(by: line / 2)
        .trim(from: 0, to: progress.map { min(1, max(0, $0)) } ?? ring.arc)
        .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
        .animation(arcMotion) {
          $0.rotationEffect(.degrees(spinning ? 270 : -90))
            .opacity(turning && still && progress == nil ? ring.pulseOpacity : 1)
        }

      if diameter >= ring.lensFrom { lens(diameter: diameter) }
    }
    .frame(width: diameter, height: diameter)
    .onAppear { turning = true }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("In progress")
  }

  private var arcMotion: Animation? {
    if progress != nil { return nil }

    return still
      ? .easeInOut(duration: ring.pulse).repeatForever()
      : .linear(duration: ring.turn).repeatForever(autoreverses: false)
  }

  private func lens(diameter: CGFloat) -> some View {
    let lens = diameter * ring.lensShare
    let pupil = diameter * ring.pupilShare
    let lit = progress.map { $0 >= 1 } ?? true

    return Circle()
      .fill(MascotLayer.void)
      .strokeBorder(MascotLayer.rim, lineWidth: max(ring.minRim, diameter * ring.rimShare))
      .frame(width: lens, height: lens)
      .overlay {
        Circle()
          .fill(lit ? tint : tint.glowDim)
          .frame(width: pupil, height: pupil)
          .offset(x: still || progress != nil ? 0 : (lens - pupil) * ring.pupilReach)
          .animation(progress == nil ? .linear(duration: ring.orbit).repeatForever(autoreverses: false) : nil) {
            $0.rotationEffect(.degrees(spinning ? 360 : 0))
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
