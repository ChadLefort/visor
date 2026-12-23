import Foundation

public struct TalkDots: Sendable {
  public struct Dot: Sendable {
    public let index: Int
    let needs: Double
    let strength: Double

    public func light(_ glow: Double) -> Double {
      let rules = TalkEyeRules.shared.dots

      return min(1, strength * (rules.base + glow)) * min(1, max(0, (glow - needs) / rules.fade))
    }
  }

  public let cells: Int
  public let dots: [Dot]

  public init(cells: Int, radius: Double, reach: Double) {
    let middle = Double(cells - 1) / 2
    let crowd = TalkEyeRules.shared.dots.crowd
    var dots: [Dot] = []

    for y in 0..<cells {
      for x in 0..<cells {
        let away = hypot(Double(x) - middle, Double(y) - middle)

        guard away > radius, away < radius * reach else { continue }

        let glow = EyeGlowRule(column: Double(x), row: Double(y), away: away, radius: radius, reach: reach)
        let needs = glow.needs / crowd

        if needs < 1 { dots.append(Dot(index: y * cells + x, needs: needs, strength: glow.strength)) }
      }
    }

    self.cells = cells
    self.dots = dots
  }
}

public struct EyeGlowRule: Sendable {
  public let needs: Double
  public let strength: Double

  public init(column: Double, row: Double, away: Double, radius: Double, reach: Double) {
    let near = max(0, 1 - away / (radius * reach))
    let rim = exp(-max(0, away - radius) / (radius * 0.24))
    let uneven = 0.55 + DitherNoise.at(row * 3 + 1, column * 5 + 1) * 0.6

    needs = DitherNoise.at(column * 5 + 1, row * 3 + 1) / (pow(near, 1.5) * 0.0265 + rim * 0.018)
    strength = (0.08 + pow(near, 1.9) * 0.44 + rim * 0.2) * uneven
  }
}
