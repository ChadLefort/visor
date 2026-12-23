import SwiftUI
import VisorKit

nonisolated struct PlanetScene: Hashable, Sendable {
  static let dot: CGFloat = 3

  let size: CGSize
  let top: CGFloat
  let eye: CGPoint
  let words: CGRect
  let inks: DitherInks

  var columns: Int { Int((size.width / Self.dot).rounded(.up)) }
  var rows: Int { Int((size.height / Self.dot).rounded(.up)) }

  @concurrent func image() async -> CGImage? {
    guard columns > 0, rows > 0 else { return nil }

    let bands = 8
    let ground = PlanetGround(self)
    let dots = await withTaskGroup(of: (Int, [UInt32]).self) { group in
      for band in 0..<bands {
        group.addTask { (band, ground.dots(in: rows * band / bands..<rows * (band + 1) / bands)) }
      }

      var parts = [[UInt32]](repeating: [], count: bands)

      for await (band, part) in group { parts[band] = part }

      return parts.flatMap { $0 }
    }

    return Task.isCancelled ? nil : Dither.image(dots, width: columns, height: rows)
  }
}

nonisolated private struct PlanetGround: Sendable {
  private static let strength = 1.2

  private let columns: Int
  private let height: Double
  private let eye: SIMD2<Double>
  private let words: SIMD2<Double>
  private let wordsReach: Double
  private let radius: Double
  private let top: Double
  private let haze: Double
  private let span: Double
  private let inks: DitherInks

  init(_ scene: PlanetScene) {
    let dot = Double(PlanetScene.dot)
    let width = Double(scene.columns)

    columns = scene.columns
    height = Double(scene.rows)
    eye = SIMD2(scene.eye.x, scene.eye.y) / dot
    words = SIMD2(scene.eye.x, scene.words.midY) / dot
    wordsReach = max(1, scene.words.height / dot / 2 * 1.25)
    radius = width * 1.05
    top = scene.top / dot
    haze = max(12, top - scene.words.maxY / dot - 6)
    span = max(width * 0.6, height)
    inks = scene.inks
  }

  func dots(in rows: Range<Int>) -> [UInt32] {
    var dots = [UInt32](repeating: 0, count: rows.count * columns)
    let bayer = Dither.bayer

    for y in rows where Double(y) > top - haze {
      for x in 0..<columns {
        dots[(y - rows.lowerBound) * columns + x] = dot(
          Double(x), Double(y), threshold: bayer[Dither.threshold(x, y)])
      }
    }

    return dots
  }

  private func dot(_ x: Double, _ y: Double, threshold: Double) -> UInt32 {
    let up = radius - hypot(x - eye.x, y - top - radius)
    let light = up > 0 ? land(up, x, y) : pow(max(0, 1 + up / haze), 2.2) * 0.42

    guard light > 0.012, light + (Dither.noise(x * 1.3, y * 2.1) - 0.5) * 0.024 > threshold else { return 0 }

    let near = max(0, 1 - hypot(x - eye.x, y - eye.y) / span)
    let behind = exp(-pow((x - words.x) / 92, 4) - pow((y - words.y) / wordsReach, 4))
    let edge = up > 0 && up < 5
    let strength = edge ? 0.16 + pow(near, 1.5) * 1.35 : (up > 0 ? 0.17 : 0.1) + pow(near, 1.8) * 0.95

    return DitherInks.dot(
      up > 0 && !edge ? inks.ground : inks.accent, strength: min(1, strength * Self.strength) * (1 - behind * 0.72))
  }

  private func land(_ up: Double, _ x: Double, _ y: Double) -> Double {
    let relief = Self.soft(x / 90, y / 60) * 0.6 + Self.soft(x / 34, y / 24) * 0.4

    return min(0.8, exp(-up / 11) * 0.62 + exp(-up / (height * 0.3)) * (0.08 + relief * 0.44))
  }

  private static func soft(_ x: Double, _ y: Double) -> Double {
    let (i, j) = (x.rounded(.down), y.rounded(.down))
    let (a, c) = (ease(x - i), ease(y - j))
    let upper = mix(Dither.noise(i, j), Dither.noise(i + 1, j), a)
    let lower = mix(Dither.noise(i, j + 1), Dither.noise(i + 1, j + 1), a)

    return mix(upper, lower, c)
  }

  private static func ease(_ value: Double) -> Double { value * value * (3 - 2 * value) }

  private static func mix(_ from: Double, _ to: Double, _ share: Double) -> Double { from + (to - from) * share }
}

struct DitherPlanet: View {
  let scene: PlanetScene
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
            width: CGFloat(image.width) * PlanetScene.dot, height: CGFloat(image.height) * PlanetScene.dot))
      }
  }
}
