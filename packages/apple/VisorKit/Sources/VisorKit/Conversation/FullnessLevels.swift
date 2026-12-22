import Foundation

/// The shares past which a usage or context ring warns in yellow, then in red, as the web colours them.
public struct FullnessLevels: Decodable, Sendable {
  public let warn: Double
  public let near: Double

  public static var usage: FullnessLevels { Contract.shared.levels.usage }
  public static var context: FullnessLevels { Contract.shared.levels.context }
}

struct Levels: Decodable, Sendable {
  let usage: FullnessLevels
  let context: FullnessLevels
}
