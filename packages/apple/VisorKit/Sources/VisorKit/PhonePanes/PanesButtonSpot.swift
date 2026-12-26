import CoreGraphics

public struct PanesButtonSpot: Equatable, Sendable {
  public static let side = 48.0
  private static let margin = 4.0
  // oxlint-disable-next-line visor/comments -- an iPhone's screen has round corners that cut off anything lower
  /// As far from the bottom as iOS keeps its own tab bar, which clears the screen's round corners.
  private static let foot = 21.0
  private static let messageBox = 130.0
  private static let edge = 6.0

  private let area: CGRect
  private let heights: ClosedRange<Double>

  public init(window: PhoneWindow, keyboard: Double?) {
    let top = window.top + Self.margin + Self.side / 2
    let bottom = (keyboard.map { $0 - Self.messageBox } ?? window.size.height - Self.foot) - Self.side / 2

    area = window.area
    heights = top...max(top, bottom)
  }

  public func rest(leading: Bool, height: Double) -> CGPoint {
    let inset = Self.margin + Self.side / 2

    return CGPoint(
      x: leading ? area.minX + inset : area.maxX - inset,
      y: min(max(area.height * height, heights.lowerBound), heights.upperBound))
  }

  public func isLeading(_ middle: CGPoint) -> Bool { middle.x < area.midX }

  public func height(_ middle: CGPoint) -> Double { area.height > 0 ? middle.y / area.height : 0 }

  public func isOff(_ middle: CGPoint) -> Bool {
    middle.x < area.minX + Self.edge || middle.x > area.maxX - Self.edge
  }

  public func leaves(from start: CGPoint, at middle: CGPoint, heading: CGPoint) -> Bool {
    if isOff(middle) { return true }

    let sideways = abs(heading.x - middle.x) > abs(heading.y - middle.y)
    let gone = isLeading(start) ? heading.x < area.minX - Self.side / 2 : heading.x > area.maxX + Self.side / 2

    return sideways && gone && isLeading(start) == isLeading(middle)
  }
}
