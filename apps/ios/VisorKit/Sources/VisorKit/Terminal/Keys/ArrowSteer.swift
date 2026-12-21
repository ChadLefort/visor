import CoreGraphics

public struct ArrowSteer: Equatable, Sendable {
  public enum Arrow: Sendable { case up, down, left, right }

  public static let hold = Duration.milliseconds(250)

  public private(set) var steering = false
  public private(set) var leaning: Arrow?
  private var steered = false

  public init() {}

  public mutating func touched() { steered = false }

  public mutating func held() {
    steering = true
    steered = true
  }

  public mutating func dragged(_ translation: CGSize) {
    if hypot(translation.width, translation.height) > 12 { held() }

    if steering { leaning = Self.arrow(translation, current: leaning) }
  }

  public func lifted() -> Bool { !steered }

  public mutating func ended() {
    steering = false
    leaning = nil
  }

  private static func arrow(_ lean: CGSize, current: Arrow?) -> Arrow? {
    let distance = hypot(lean.width, lean.height)
    let threshold: CGFloat = current == nil ? 16 : 10

    guard distance > threshold else { return nil }

    if abs(lean.width) > abs(lean.height) { return lean.width > 0 ? .right : .left }

    return lean.height > 0 ? .down : .up
  }
}
