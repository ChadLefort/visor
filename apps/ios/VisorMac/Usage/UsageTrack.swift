import SwiftUI

struct UsageTrack: View {
  let percent: Double
  let tint: Color
  var height: CGFloat = 12

  var body: some View {
    Canvas { context, size in
      let filled = size.width * min(100, max(0, percent)) / 100

      for x in stride(from: 0, to: size.width, by: 8) {
        let bar = Path(CGRect(x: x, y: 0, width: min(6, size.width - x), height: size.height))

        context.fill(bar, with: .color(x < filled ? tint : tint.opacity(0.15)))
      }
    }
    .frame(height: height)
    .accessibilityHidden(true)
  }
}
