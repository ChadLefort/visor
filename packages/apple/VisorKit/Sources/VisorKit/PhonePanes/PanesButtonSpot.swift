import CoreGraphics

public struct PanesButtonSpot: Equatable, Sendable {
  public static let side = 48.0
  private static let margin = 4.0
  // oxlint-disable-next-line visor/comments -- an iPhone's screen has round corners that cut off anything lower
  /// As far from the bottom as iOS keeps its own tab bar, which clears the screen's round corners.
  private static let foot = 21.0
  private static let messageBox = 130.0
  private static let inset = margin + side / 2
  private static let edge = 2.0
  private static let push = 12.0

  private let area: CGRect
  private let widths: ClosedRange<Double>
  private let heights: ClosedRange<Double>

  public init(window: PhoneWindow, keyboard: Double?) {
    let top = window.top + Self.inset
    let bottom = (keyboard.map { $0 - Self.messageBox } ?? window.size.height - Self.foot) - Self.side / 2

    area = window.area
    widths = (area.minX + Self.inset)...max(area.minX + Self.inset, area.maxX - Self.inset)
    heights = top...max(top, bottom)
  }

  public func rest(across: Double, height: Double) -> CGPoint {
    let x = widths.lowerBound + across * (widths.upperBound - widths.lowerBound)
    let y = area.height * height

    return CGPoint(
      x: min(max(x, widths.lowerBound), widths.upperBound), y: min(max(y, heights.lowerBound), heights.upperBound))
  }

  public func isLeading(_ middle: CGPoint) -> Bool { middle.x < area.midX }

  public func across(_ middle: CGPoint) -> Double {
    let room = widths.upperBound - widths.lowerBound

    return room > 0 ? min(max((middle.x - widths.lowerBound) / room, 0), 1) : 0
  }

  public func height(_ middle: CGPoint) -> Double { area.height > 0 ? middle.y / area.height : 0 }

  public func isOff(_ middle: CGPoint) -> Bool { past(middle) > -Self.edge }

  public func leaves(from start: CGPoint, at middle: CGPoint, heading: CGPoint) -> Bool {
    if isOff(middle) { return true }

    let sideways = abs(middle.x - start.x) > 2 * abs(middle.y - start.y)
    let pushed = past(middle) > Self.push - Self.inset

    return sideways && pushed && past(heading) > Self.side && isLeading(heading) == isLeading(middle)
  }

  private func past(_ middle: CGPoint) -> Double { max(area.minX - middle.x, middle.x - area.maxX) }
}
