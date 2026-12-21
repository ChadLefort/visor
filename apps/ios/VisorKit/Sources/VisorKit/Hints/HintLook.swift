import Foundation

public struct HintLook: Decodable, Sendable {
  let delayMs: Int
  public let maxWidth: Double
  public let paddingX: Double
  public let paddingY: Double
  public let fontSize: Double
  public let radius: Double

  public var delay: Duration { .milliseconds(delayMs) }

  public static var shared: HintLook { Contract.shared.hint }
}
