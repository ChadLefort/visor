import SwiftUI
import VisorKit

nonisolated struct DotPatch: Hashable, Sendable {
  enum Shape: Hashable, Sendable {
    case halo(radius: CGFloat)
    case corner
  }

  static let dot: CGFloat = 3

  let shape: Shape
  let size: CGSize
  let ink: SIMD3<Double>

  @concurrent func image() async -> CGImage? {
    let columns = Int(size.width / Self.dot)
    let rows = Int(size.height / Self.dot)

    guard columns > 0, rows > 0 else { return nil }

    var dots = [UInt32](repeating: 0, count: columns * rows)

    for y in 0..<rows {
      for x in 0..<columns {
        let glow = glow((Double(x) + 0.5) / Double(columns), (Double(y) + 0.5) / Double(rows))

        guard glow.share > DitherSpread.threshold(x, y) else { continue }

        dots[y * columns + x] = DitherInks.dot(ink, strength: glow.strength)
      }
    }

    return Task.isCancelled ? nil : Dither.image(dots, width: columns, height: rows)
  }

  private func glow(_ x: Double, _ y: Double) -> (share: Double, strength: Double) {
    switch shape {
    case .halo(let radius):
      let edge = radius / size.width * 2
      let far = hypot(x * 2 - 1, y * 2 - 1)

      guard far > edge else { return (0, 0) }

      let near = max(0, (1 - far) / (1 - edge))

      return (near * near * 0.07, 0.1 + near * 0.2)
    case .corner:
      let near = max(0, 1 - hypot(1 - x, 1 - y))

      return (near * 0.02, 0.1 + near * 0.08)
    }
  }
}

struct DitherDots: View {
  let shape: DotPatch.Shape
  let size: CGSize
  @State private var drawn: CGImage?

  var body: some View {
    let patch = DotPatch(shape: shape, size: size, ink: DitherInks(ThemeStore.shared.theme).accent)

    Color.clear
      .frame(width: size.width, height: size.height)
      .overlay(alignment: .bottomTrailing) {
        if let drawn {
          Image(decorative: drawn, scale: 1)
            .resizable()
            .interpolation(.none)
            .frame(width: CGFloat(drawn.width) * DotPatch.dot, height: CGFloat(drawn.height) * DotPatch.dot)
        }
      }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .task(id: patch) {
        guard let image = await patch.image(), !Task.isCancelled else { return }

        drawn = image
      }
  }
}
