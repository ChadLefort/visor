import SwiftUI
import VisorKit

struct TalkRowMark: View {
  var glows = true

  static let size: CGFloat = 25

  var body: some View {
    StillMascot(size: MascotLayer.canvas(showing: Self.size), glows: glows)
      .frame(width: Self.size, height: Self.size)
  }
}

extension MascotLayer {
  static func canvas(showing art: CGFloat) -> CGFloat { art * 64 / span }

  private static let span: CGFloat = {
    let cells = body.flatMap { $0.cells }
    let across = (cells.map(\.x).max() ?? 63) - (cells.map(\.x).min() ?? 0)
    let down = (cells.map(\.y).max() ?? 63) - (cells.map(\.y).min() ?? 0)

    return CGFloat(max(across, down) + 1)
  }()
}

extension MascotModel {
  var talkLevels: [Float] {
    switch phase {
    case .listening, .thinking, .speaking:
      let count = Float(levels.count)

      return levels.enumerated().map { index, level in
        level * pow(sin(.pi * (Float(index) + 0.5) / count), 0.7)
      }
    case .starting, .ready, .resting, .failed, .microphoneOff:
      return VoiceLevels.resting
    }
  }
}

extension MascotModel.Phase {
  var barColor: Color {
    switch self {
    case .listening: Palette.text
    case .speaking: Palette.accent
    case .starting, .ready, .thinking, .resting, .failed, .microphoneOff: Palette.dim
    }
  }
}
