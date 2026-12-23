import SwiftUI
import VisorKit

nonisolated struct DotPatch: Hashable, Sendable {
  enum Shape: Hashable, Sendable {
    case glow(radius: CGFloat, top: CGFloat, words: ClosedRange<CGFloat>)
    case loose
  }

  static let dot: CGFloat = 3
  static let reach: CGFloat = 3.3
  private static let header = 17.0

  let shape: Shape
  let size: CGSize
  let inks: DitherInks

  @concurrent func image() async -> CGImage? {
    let columns = Int((size.width / Self.dot).rounded(.up))
    let rows = Int((size.height / Self.dot).rounded(.up))

    guard columns > 0, rows > 0 else { return nil }

    var dots = [UInt32](repeating: 0, count: columns * rows)

    for y in 0..<rows {
      for x in 0..<columns { dots[y * columns + x] = dot(x, y) }
    }

    return Task.isCancelled ? nil : Dither.image(dots, width: columns, height: rows)
  }

  private func dot(_ x: Int, _ y: Int) -> UInt32 {
    switch shape {
    case .glow(let radius, let top, let words): glow(x, y, radius: radius, top: top, words: words)
    case .loose: loose(Double(x), Double(y))
    }
  }

  private func glow(_ x: Int, _ y: Int, radius: CGFloat, top: CGFloat, words: ClosedRange<CGFloat>) -> UInt32 {
    let dot = Double(Self.dot)
    let across = Double(x) + 0.5 - size.width / dot / 2
    let down = Double(y) + 0.5 - size.height / dot / 2
    let edge = radius / dot
    let far = hypot(across, down)

    guard far > edge else { return 0 }

    let near = max(0, 1 - far / (Self.reach * edge))
    let rim = exp((edge - far) / (edge * 0.24))
    let open = Self.clear(down + top / dot) * (1 - Self.behind(across, down, words: words))

    let column = Double(x)
    let row = Double(y)

    guard near > 0, (pow(near, 1.5) * 0.0265 + rim * 0.018) * open > DitherNoise.at(column * 5 + 1, row * 3 + 1) else {
      return 0
    }

    let uneven = 0.55 + DitherNoise.at(row * 3 + 1, column * 5 + 1) * 0.6

    return DitherInks.dot(inks.accent, strength: min(1, (0.08 + pow(near, 1.9) * 0.44 + rim * 0.2) * open * uneven))
  }

  private func loose(_ x: Double, _ y: Double) -> UInt32 {
    guard y > Self.header, DitherNoise.at(x * 3, y * 7) > 0.9985 else { return 0 }

    return DitherInks.dot(DitherNoise.at(y, x) < 0.5 ? inks.dim : inks.accent, strength: 0.2)
  }

  private static func clear(_ down: Double) -> Double { 1 - exp(-pow(max(0, down + header) / header, 4)) }

  private static func behind(_ across: Double, _ down: Double, words: ClosedRange<CGFloat>) -> Double {
    let middle = (words.lowerBound + words.upperBound) / 2 / dot
    let half = (words.upperBound - words.lowerBound) / 2 / dot * 1.25

    return exp(-pow(across / 92, 4) - pow((down - middle) / half, 4))
  }
}

struct DitherDots: View {
  let shape: DotPatch.Shape
  let size: CGSize
  @State private var drawn: CGImage?

  var body: some View {
    let patch = DotPatch(shape: shape, size: size, inks: DitherInks(ThemeStore.shared.theme))

    Color.clear
      .frame(width: size.width, height: size.height)
      .overlay(alignment: .topLeading) {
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

struct EyeGlow: View {
  let eye: CGFloat
  let top: CGFloat
  let words: ClosedRange<CGFloat>

  var body: some View {
    let reach = eye * DotPatch.reach

    DitherDots(shape: .glow(radius: eye / 2, top: top, words: words), size: CGSize(width: reach, height: reach))
  }
}
