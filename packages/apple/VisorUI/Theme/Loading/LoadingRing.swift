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
  var calm = false
  @Environment(\.accessibilityReduceMotion) private var still

  private let ring = LoadingRingRules.shared

  private var moving: Bool { progress == nil }

  private func turn(_ period: Double) -> TurnPace { calm ? .beat(ring.beat) : .steady(period) }

  var body: some View {
    let diameter = size.diameter
    let line = max(ring.minLine, diameter * ring.lineShare)

    ZStack {
      Circle().strokeBorder(tint.opacity(ring.trackOpacity), lineWidth: line)

      TurningShape(
        outline: Circle().inset(by: line / 2).trim(from: 0, to: progress.map { min(1, max(0, $0)) } ?? ring.arc)
          .rotation(.degrees(-90)),
        stroke: StrokeStyle(lineWidth: line, lineCap: .round), tint: tint, turn: turn(ring.turn),
        pulse: .init(opacity: ring.pulseOpacity, duration: ring.pulse), moves: moving)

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
    let reach = still || !moving ? 0 : (lens - pupil) * ring.pupilReach

    return Circle()
      .fill(MascotLayer.void)
      .strokeBorder(Color(hexString: ring.rim) ?? .gray, lineWidth: max(ring.minRim, diameter * ring.rimShare))
      .frame(width: lens, height: lens)
      .overlay {
        TurningShape(
          outline: Circle().size(width: pupil, height: pupil)
            .offset(x: (lens - pupil) / 2 + reach, y: (lens - pupil) / 2),
          tint: lit ? tint : tint.mix(with: .black, by: 0.5), turn: turn(ring.orbit), moves: moving)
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
