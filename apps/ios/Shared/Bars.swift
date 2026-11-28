import SwiftUI

/// The mascot's level bars: the mic while it listens, Visor's voice while it speaks, and dashes while it
/// thinks. The app's voice view and the Dynamic Island draw the same ones.
struct Bars: View {
  let levels: [Float]
  let color: Color
  var dashed = false
  var width: CGFloat = 8
  var spacing: CGFloat = 6
  var height: CGFloat = 40

  var body: some View {
    HStack(spacing: spacing) {
      ForEach(Array(levels.enumerated()), id: \.offset) { _, level in
        RoundedRectangle(cornerRadius: width * 0.19)
          .fill(color)
          .frame(width: width, height: dashed ? max(2, height * 0.125) : max(width * 0.75, CGFloat(level) * height))
      }
    }
    .frame(height: height)
    .animation(.easeOut(duration: 0.12), value: levels)
    .accessibilityHidden(true)
  }
}
