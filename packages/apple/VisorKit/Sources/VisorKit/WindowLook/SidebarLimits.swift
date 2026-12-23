public struct SidebarLimits: Decodable, Sendable {
  public struct Side: Decodable, Sendable {
    public let min: Double
    public let max: Double
    public let `default`: Double

    public init(min: Double, max: Double, default: Double) {
      self.min = min
      self.max = max
      self.default = `default`
    }

    public func clamp(_ width: Double) -> Double { Swift.min(Swift.max(width, min), max) }
  }

  public let navigation: Side
  public let details: Side

  public static var shared: SidebarLimits { Contract.shared.sidebarLimits }
}
