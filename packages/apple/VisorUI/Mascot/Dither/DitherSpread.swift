import Foundation
import VisorKit

nonisolated enum DitherSpread {
  private static let size = 48
  private static let reach = 7

  static func threshold(_ x: Int, _ y: Int) -> Double { order[cell(x, y)] }

  private static func cell(_ x: Int, _ y: Int) -> Int { (y + size) % size * size + (x + size) % size }

  private static let order: [Double] = {
    var crowded = (0..<size * size).map { DitherNoise.at(Double($0), 1) / 1000 }
    var order = crowded

    for step in order.indices {
      let emptiest = crowded.indices.min { crowded[$0] < crowded[$1] } ?? 0

      order[emptiest] = (Double(step) + 0.5) / Double(order.count)

      for dy in -reach...reach {
        for dx in -reach...reach {
          crowded[cell(emptiest % size + dx, emptiest / size + dy)] += exp(-Double(dx * dx + dy * dy) / 7.2)
        }
      }

      crowded[emptiest] = .infinity
    }

    return order
  }()
}
