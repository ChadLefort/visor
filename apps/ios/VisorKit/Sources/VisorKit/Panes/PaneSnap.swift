import Foundation

public enum PaneSnap {
  public static let fractions = [0.25, 1.0 / 3, 0.5, 2.0 / 3, 0.75]
  public static let reach = 6.0

  public static func settle(
    _ position: Double, for divider: PaneDivider, among dividers: [PaneDivider], gap: Double
  )
    -> (position: Double, snapped: Bool)
  {
    let others = dividers.filter { $0.axis == divider.axis && $0.path != divider.path }.map(\.middle)
    let points = (fractions.map { divider.position(of: $0, gap: gap) } + others).filter { candidate in
      abs(divider.position(of: divider.share(at: candidate, gap: gap), gap: gap) - candidate) < 0.5
    }

    guard let nearest = points.min(by: { abs($0 - position) < abs($1 - position) }), abs(nearest - position) <= reach
    else { return (position, false) }

    return (nearest, true)
  }
}
