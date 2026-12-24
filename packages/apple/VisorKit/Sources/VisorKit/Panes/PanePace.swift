public struct PanePace: Equatable, Sendable {
  public static let payback = 2.0

  private var ready = 0.0

  public init() {}

  public func isReady(at time: Double) -> Bool { time >= ready }

  public mutating func laidOut(from start: Double, to end: Double) { ready = end + (end - start) * Self.payback }
}
