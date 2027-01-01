import SwiftUI
import VisorKit

struct ProviderMark: View {
  let provider: String
  var size: CGFloat = 14
  var color = Palette.text

  var body: some View {
    if let image = ProviderMarkRule.image(for: provider) {
      Image(image).resizable().scaledToFit().frame(width: size, height: size).foregroundStyle(color)
    } else {
      Image(systemName: "cpu").font(.system(size: size * 0.85)).foregroundStyle(Palette.muted)
    }
  }
}

struct Ring: View {
  let percent: Double?
  let color: Color
  var track = Palette.border
  var width: CGFloat = 2.5

  var body: some View {
    ZStack {
      Circle().stroke(track, lineWidth: width)

      if let percent {
        Circle()
          .trim(from: 0, to: min(percent, 100) / 100)
          .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
    }
  }
}

struct RingShare: View {
  let percent: Double?
  let color: Color
  var track = Palette.border

  var body: some View {
    HStack(spacing: 5) {
      Ring(percent: percent, color: color, track: track).frame(width: 15, height: 15)

      Text(percent.map { "\(Int($0.rounded()))%" } ?? "n/a").font(.mono(12)).foregroundStyle(color)
    }
  }
}

struct RingChip: View {
  let percent: Double?
  let color: Color

  var body: some View {
    RingShare(percent: percent, color: color)
      .padding(.horizontal, 9)
      .frame(minHeight: 30)
      .controlGlass(in: .capsule)
  }

  static func context(_ percent: Double?) -> Color { color(percent, .context) }

  static func usage(_ percent: Double?) -> Color { color(percent, .usage) }

  private static func color(_ percent: Double?, _ levels: FullnessLevels) -> Color {
    guard let percent else { return Palette.text }

    return percent > levels.near ? Palette.red : percent > levels.warn ? Palette.yellow : Palette.teal
  }
}

struct ChipChevron: View {
  var body: some View {
    Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.dim)
  }
}

struct ModelChipLabel: View {
  let model: (provider: String, name: String)?
  let thinking: String?
  var open = false

  init(model: ModelOption?, thinking: ThinkingLevel, open: Bool = false) {
    self.init(model: model.map { ($0.provider, ComposerLook.chipName($0)) }, thinking: thinking.rawValue, open: open)
  }

  init(model: (provider: String, name: String)?, thinking: String?, open: Bool = false) {
    self.model = model
    self.thinking = thinking
    self.open = open
  }

  var body: some View {
    HStack(spacing: 6) {
      if let model {
        ChipModelMark(provider: model.provider)
        Text(model.name).font(ChatFont.chipName).foregroundStyle(Palette.muted)
      } else {
        Text("Model").font(ChatFont.chipName).foregroundStyle(Palette.muted)
      }

      if let thinking, thinking != ThinkingLevel.off.rawValue {
        Text(thinking).font(ChatFont.chipName).foregroundStyle(Palette.purple)
      }

      if ComposerLook.chipChevron { ChipChevron() }
    }
    .chip(open: open)
  }
}
