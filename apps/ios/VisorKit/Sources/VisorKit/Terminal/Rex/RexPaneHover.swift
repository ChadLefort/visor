import CoreGraphics

public struct RexPaneHover {
  public var frame = CGRect.zero
  public private(set) var hovered: String?
  private var start: CGPoint?
  private var moved = false

  public init() {}

  public mutating func track(_ point: CGPoint, in window: RexSessions.Window) -> Bool {
    guard let start else {
      self.start = point
      return false
    }

    moved = moved || hypot(point.x - start.x, point.y - start.y) > 8

    guard moved else { return false }

    let pane = window.pane(at: CGPoint(x: point.x - frame.minX, y: point.y - frame.minY), in: frame.size)

    guard hovered != pane?.id else { return false }

    hovered = pane?.id

    return pane != nil
  }

  public mutating func release(in window: RexSessions.Window?) -> RexSessions.Pane? {
    defer { hovered = nil }

    return window?.panes.first { $0.id == hovered }
  }
}
