import CoreGraphics
import Foundation

nonisolated struct EyeLook: Equatable, Sendable {
  var x = 0.0
  var y = 0.0
  var lid = 0.0
  var time = 0.0
}

nonisolated struct DitherEye: Sendable {
  static let dot: CGFloat = 2

  let cells: Int
  private let shell: [UInt32]
  private let lens: [Spot]
  private let text: UInt32
  private let accent: UInt32
  private let shade: UInt32

  private struct Spot: Sendable {
    let index: Int
    let u: Double
    let v: Double
    let threshold: Double
  }

  init(cells: Int, inks: DitherInks) {
    let text = DitherInks.dot(inks.shell)
    let shade = DitherInks.dot(inks.shade)
    let radius = Double(cells) / 2
    var shell = [UInt32](repeating: 0, count: cells * cells)
    var lens: [Spot] = []

    for y in 0..<cells {
      for x in 0..<cells {
        let u = (Double(x) + 0.5 - radius) / radius
        let v = (Double(y) + 0.5 - radius) / radius
        let r = hypot(u, v)

        guard r <= 1 else { continue }

        let threshold = Dither.bayer[Dither.threshold(x, y)]

        if r > 0.455 {
          shell[y * cells + x] = Self.shellDot(u, v, r, threshold: threshold, inks: inks)
        } else {
          lens.append(Spot(index: y * cells + x, u: u, v: v, threshold: threshold))
        }
      }
    }

    self.cells = cells
    self.shell = shell
    self.lens = lens
    self.text = text
    self.shade = shade
    accent = DitherInks.dot(inks.accent)
  }

  func image(_ look: EyeLook) -> CGImage? {
    var dots = shell

    for spot in lens { dots[spot.index] = color(of: spot, look) }

    return Dither.image(dots, width: cells, height: cells)
  }

  private static func shellDot(
    _ u: Double, _ v: Double, _ r: Double, threshold: Double, inks: DitherInks
  ) -> UInt32 {
    let light = -0.3 * u - 0.72 * v + 0.62 * (1 - r * r).squareRoot()

    guard r > 0.5 else { return DitherInks.dot(0.35 - light * 0.9 > threshold ? inks.shell : inks.shade) }

    let groove = abs(r - 0.86) < 0.012 || abs(r - 0.58) < 0.01 ? -0.4 : 0
    let turn = (atan2(v, u) / .pi * 6 + 12.5).truncatingRemainder(dividingBy: 1)
    let bolt = abs(turn - 0.5) < 0.035 && r > 0.88 && r < 0.96 ? -0.45 : 0
    let grain = (Dither.noise((u * 160).rounded(), (v * 160).rounded()) - 0.5) * 0.08
    let shell = min(1, max(0.1, 0.31 + light * 0.63 + groove + bolt + grain))
    let lift = pow(max(0, (r - 0.62) / 0.38), 1.6) * pow(max(0, (v / r - 0.1) / 0.9), 1.2)
    let fromPlanet = lift > shell * 0.8

    guard (fromPlanet ? 0.14 + lift * 0.62 + groove + bolt : shell) > threshold else {
      return fromPlanet ? 0 : inks.hollow.map { DitherInks.dot($0) } ?? 0
    }

    return DitherInks.dot(fromPlanet ? inks.accent : inks.shell)
  }

  private func color(of spot: Spot, _ look: EyeLook) -> UInt32 {
    let (u, v) = (spot.u, spot.v)

    if look.lid > 0, abs(v) > 0.46 * (1 - look.lid) {
      return 0.34 - v * 0.6 - u * 0.4 > spot.threshold ? text : shade
    }

    let x = u - look.x * 0.13
    let y = v - look.y * 0.13

    if hypot(x + 0.095, y + 0.1) < 0.04 { return text }

    return Self.irisLight(x, y, time: look.time) > spot.threshold ? accent : shade
  }

  private static func irisLight(_ x: Double, _ y: Double, time: Double) -> Double {
    let q = hypot(x, y)

    if q < 0.1 { return 0.05 }

    if q < 0.265 {
      let spoke = sin(atan2(y, x) * 22 + sin(q * 40) * 1.4 + time * 0.5) * 0.13

      return 1.05 - abs(q - 0.15) * 4.2 + spoke
    }

    return q < 0.3 ? 0.02 : 0.42 - (q - 0.3) * 2.4
  }
}
