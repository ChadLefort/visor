import SwiftUI
import VisorKit

nonisolated struct GlowScene: Hashable, Sendable {
  static let dot: CGFloat = 3

  let size: CGSize
  let eye: CGPoint
  let radius: CGFloat
  let words: ClosedRange<CGFloat>
  let header: CGFloat
  let inks: DitherInks

  var columns: Int { Int((size.width / Self.dot).rounded(.up)) }
  var rows: Int { Int((size.height / Self.dot).rounded(.up)) }

  @concurrent func image() async -> CGImage? {
    guard columns > 0, rows > 0 else { return nil }

    let bands = 8
    let light = GlowLight(self)
    let dots = await withTaskGroup(of: (Int, [UInt32]).self) { group in
      for band in 0..<bands {
        group.addTask { (band, light.dots(in: rows * band / bands..<rows * (band + 1) / bands)) }
      }

      var parts = [[UInt32]](repeating: [], count: bands)

      for await (band, part) in group { parts[band] = part }

      return parts.flatMap { $0 }
    }

    return Task.isCancelled ? nil : Dither.image(dots, width: columns, height: rows)
  }
}

nonisolated private struct GlowLight: Sendable {
  private let columns: Int
  private let eye: SIMD2<Double>
  private let radius: Double
  private let words: Double
  private let wordsReach: Double
  private let header: Double
  private let span: Double
  private let inks: DitherInks

  init(_ scene: GlowScene) {
    let dot = Double(GlowScene.dot)

    columns = scene.columns
    eye = SIMD2(scene.eye.x, scene.eye.y) / dot
    radius = scene.radius / dot
    words = (scene.words.lowerBound + scene.words.upperBound) / 2 / dot
    wordsReach = max(1, (scene.words.upperBound - scene.words.lowerBound) / dot / 2 * 1.25)
    header = max(1, scene.header / dot)
    span = max(Double(scene.columns) * 0.6, Double(scene.rows))
    inks = scene.inks
  }

  func dots(in rows: Range<Int>) -> [UInt32] {
    var dots = [UInt32](repeating: 0, count: rows.count * columns)

    for y in rows {
      for x in 0..<columns { dots[(y - rows.lowerBound) * columns + x] = dot(x, y) }
    }

    return dots
  }

  private func dot(_ column: Int, _ row: Int) -> UInt32 {
    let (x, y) = (Double(column), Double(row))
    let far = hypot(x - eye.x, y - eye.y)

    guard far > radius else { return 0 }

    let near = max(0, 1 - far / span)
    let rim = exp((radius - far) / (radius * 0.4))
    let behind = exp(-pow((x - eye.x) / 92, 4) - pow((y - words) / wordsReach, 4))
    let open = (1 - behind) * (1 - exp(-pow(y / header, 4)))
    let star = open > 0.95 && DitherNoise.at(x * 3, y * 7) > 0.9985

    guard star || (pow(near, 1.5) * 0.053 + rim * 0.1) * open > DitherSpread.threshold(column, row) else { return 0 }

    let strength = star ? 0.2 + near * 0.7 : 0.08 + pow(near, 1.9) * 0.44 + rim * 0.2

    return DitherInks.dot(
      star && DitherNoise.at(y, x) < 0.5 ? inks.dim : inks.accent, strength: strength * open)
  }
}

struct DitherGlow: View {
  let scene: GlowScene
  @State private var drawn: Drawn?

  private struct Drawn {
    let image: CGImage
    let size: CGSize
  }

  var body: some View {
    Color.clear
      .overlay(alignment: .topLeading) {
        if let drawn {
          Image(decorative: drawn.image, scale: 1)
            .resizable()
            .interpolation(.none)
            .frame(width: drawn.size.width, height: drawn.size.height)
        }
      }
      .clipped()
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .task(id: scene) {
        guard let image = await scene.image(), !Task.isCancelled else { return }

        drawn = Drawn(
          image: image,
          size: CGSize(
            width: CGFloat(image.width) * GlowScene.dot, height: CGFloat(image.height) * GlowScene.dot))
      }
  }
}
