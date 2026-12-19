public struct SidebarLimits: Decodable, Sendable {
  public struct Side: Decodable, Sendable {
    public let min: Double
    public let max: Double
    public let `default`: Double

    public func clamp(_ width: Double) -> Double { Swift.min(Swift.max(width, min), max) }
  }

  public let navigation: Side
  public let details: Side

  public static var shared: SidebarLimits { Contract.shared.sidebarLimits }
}
