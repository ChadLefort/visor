import SwiftUI
import VisorKit

struct UsageRingFace: View {
  let limits: [HomeUsageLimit]
  var size: CGFloat = 28

  var body: some View {
    let shown = limits.prefix(3)

    Group {
      if let only = shown.first, shown.count == 1 {
        Ring(percent: only.percent, color: RingChip.usage(only.percent))
          .overlay {
            Text("\(Int(only.percent.rounded()))")
              .font(.system(size: min(11, size * 0.45), weight: .bold, design: .rounded))
              .foregroundStyle(Palette.text)
          }
      } else if shown.isEmpty {
        Ring(percent: 0, color: Palette.dim).overlay { empty }
      } else {
        rings(Array(shown))
      }
    }
    .frame(width: size, height: size)
    .accessibilityLabel(limits.isEmpty ? "Usage" : "Usage: \(HomeUsageLimit.summary(limits))")
  }

  private func rings(_ shown: [HomeUsageLimit]) -> some View {
    let width = size * (shown.count == 2 ? 0.1375 : 0.1125)
    let step = 2 * (width + size * 0.05)

    return ZStack {
      ForEach(Array(shown.enumerated()), id: \.element.id) { index, limit in
        let side = size - CGFloat(index) * step

        Ring(percent: limit.percent, color: UsageTone.of(limit.provider), width: width).frame(width: side, height: side)
      }
    }
  }

  @ViewBuilder private var empty: some View {
    #if os(iOS)
      Image(systemName: "gauge.open.with.lines.needle.33percent")
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(Palette.dim)
    #endif
  }
}
