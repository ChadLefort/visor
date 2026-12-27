import Foundation

public struct LooseDot: Sendable {
  public enum Ink: String, Decodable, Sendable { case accent, dim }

  private static let header = 17

  public let ink: Ink
  public let strength = 0.2

  public init?(_ column: Int, _ row: Int) {
    let x = Double(column)
    let y = Double(row)

    guard row > Self.header, DitherNoise.at(x * 3, y * 7) > 0.9985 else { return nil }

    ink = DitherNoise.at(y, x) < 0.5 ? .dim : .accent
  }
}
