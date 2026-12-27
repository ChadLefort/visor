import SwiftUI
import VisorKit

extension Palette {
  static func stage(_ stage: String) -> Color { named(PaletteKeys.stage(stage)) }

  static func stageText(_ stage: String) -> Color { self.stage(stage).mix(with: text, by: 0.3) }

  static func stageSoft(_ stage: String) -> Color { self.stage(stage).opacity(0.14) }
}

struct StagePill: View {
  let label: String
  let stage: String
  var chevron = false

  var body: some View {
    HStack(spacing: 6) {
      if Look.checksApproved, stage == "approved" {
        Image(systemName: "checkmark").font(.system(size: Look.dot + 3, weight: .heavy))
      } else {
        Circle().fill(Palette.stage(stage)).frame(width: Look.dot, height: Look.dot)
      }
      Text(label).lineLimit(1)
      if chevron { Image(systemName: "chevron.down").font(.caption2.weight(.semibold)) }
    }
    .font(Look.font)
    .padding(.horizontal, Look.side)
    .padding(.vertical, Look.top)
    .stageColors(stage)
  }

  private enum Look {
    #if os(macOS)
      static let font = Font.mono(.caption, weight: .medium)
      static let checksApproved = true
      static let dot: CGFloat = 7
      static let side: CGFloat = 8
      static let top: CGFloat = 4
    #else
      static let font = Font.subheadline.weight(.medium)
      static let checksApproved = false
      static let dot: CGFloat = 8
      static let side: CGFloat = 10
      static let top: CGFloat = 5
    #endif
  }
}

extension View {
  func stageColors(_ stage: String) -> some View {
    foregroundStyle(Palette.stageText(stage)).background(Palette.stageSoft(stage), in: .capsule)
  }
}
