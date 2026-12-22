import SwiftUI
import VisorKit

struct UsageRing: View {
  let percent: Double
  var size: CGFloat = 28

  var body: some View {
    Ring(percent: percent, color: RingChip.usage(percent))
      .overlay {
        Text("\(Int(percent.rounded()))")
          .font(.system(size: 11, weight: .bold, design: .rounded))
          .foregroundStyle(Palette.text)
      }
      .frame(width: size, height: size)
  }
}

struct UsageRingFace: View {
  let tightest: HomeUsageLimit?
  var size: CGFloat = 28

  var body: some View {
    Group {
      if let tightest {
        UsageRing(percent: tightest.percent, size: size)
      } else {
        Ring(percent: 0, color: Palette.dim)
          .overlay { empty }
          .frame(width: size, height: size)
      }
    }
    .accessibilityLabel(tightest.map { "Usage \(UsagePercent.text($0.percent))" } ?? "Usage")
  }

  @ViewBuilder private var empty: some View {
    #if os(iOS)
      Image(systemName: "gauge.open.with.lines.needle.33percent")
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(Palette.dim)
    #endif
  }
}
