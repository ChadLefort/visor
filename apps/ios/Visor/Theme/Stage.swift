import SwiftUI
import VisorKit

extension Palette {
  static func stage(_ stage: String) -> Color { named(PaletteKeys.stage(stage)) }
}

struct StagePill: View {
  let label: String
  let stage: String
  var chevron = false

  var body: some View {
    HStack(spacing: 6) {
      Circle().fill(Palette.stage(stage)).frame(width: 8, height: 8)
      Text(label).lineLimit(1)
      if chevron { Image(systemName: "chevron.down").font(.caption2.weight(.semibold)) }
    }
    .font(.subheadline.weight(.medium))
    .padding(.horizontal, 10)
    .padding(.vertical, 5)
    .stageColors(stage)
  }
}

extension View {
  func stageColors(_ stage: String) -> some View {
    foregroundStyle(Palette.stage(stage).mix(with: Palette.text, by: 0.3))
      .background(Palette.stage(stage).opacity(0.14), in: .capsule)
  }
}
