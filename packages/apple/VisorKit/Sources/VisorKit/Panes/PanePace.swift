public struct PanePace: Sendable {
  public static let payback = 2.0

  private var ready = 0.0
  private var layouts: [PaneID: Double] = [:]

  public init() {}

  public func mayLayOut(at time: Double) -> Bool { time >= ready }

  public func lastLayout(of pane: PaneID) -> Double { layouts[pane] ?? 0 }

  public mutating func laidOut(_ pane: PaneID, from start: Double, to end: Double) {
    layouts[pane] = end
    ready = end + (end - start) * Self.payback
  }
}
