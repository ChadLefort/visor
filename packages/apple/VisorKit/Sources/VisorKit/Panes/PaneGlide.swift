public struct PaneGlide: Equatable, Sendable {
  public static let longestStep = 1.0 / 30

  public private(set) var elapsed = 0.0
  private var shown: Double?

  public init() {}

  public mutating func advance(from now: Double, to next: Double) {
    elapsed += min(next - (shown ?? now), Self.longestStep)
    shown = next
  }
}
