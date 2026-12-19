import SwiftUI

struct SegmentedBar: View {
  enum Size {
    case regular, large

    var height: CGFloat { self == .large ? 20 : 12 }
    var segment: CGFloat { self == .large ? 6 : 4 }
  }

  private static let gap: CGFloat = 2
  let fraction: Double
  var tint = Palette.accent
  var size = Size.regular

  var body: some View {
    let share = min(max(fraction, 0), 1)

    Canvas { context, area in
      let filled = area.width * share
      var track = Path()
      var fill = Path()

      for x in stride(from: 0, to: area.width, by: size.segment + Self.gap) {
        let width = min(size.segment, area.width - x)

        track.addRect(CGRect(x: x, y: 0, width: width, height: area.height))

        if filled > x { fill.addRect(CGRect(x: x, y: 0, width: min(width, filled - x), height: area.height)) }
      }

      context.fill(track, with: .color(tint.opacity(0.15)))
      context.fill(fill, with: .color(tint))
    }
    .frame(height: size.height)
    .accessibilityElement()
    .accessibilityValue(Text(share, format: .percent.precision(.fractionLength(0))))
  }
}
