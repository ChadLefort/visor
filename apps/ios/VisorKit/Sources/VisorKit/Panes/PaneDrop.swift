import CoreGraphics
import Foundation

public enum PaneDropTarget: Equatable, Sendable {
  case beside(PaneID, PaneSide)
  case onto(PaneID)
  case along(PaneSide)
}

public struct PaneDrop: Equatable, Sendable {
  public static let edgeReach = 24.0
  public static let zoneDepth = 56.0...220.0

  public let target: PaneDropTarget
  public let lit: CGRect
  public let dimmed: CGRect?
  public let full: Bool

  public static func find(at point: CGPoint, in workspace: PaneWorkspace, bounds: CGRect) -> PaneDrop? {
    guard bounds.contains(point) else { return nil }

    if let maximized = workspace.maximized {
      return PaneDrop(target: .onto(maximized), lit: bounds, dimmed: nil, full: false)
    }

    let probe = PaneID()

    if let side = nearest(to: point, in: bounds, within: { _ in edgeReach }),
      let frame = workspace.splittingRoot(side, new: probe, in: bounds)?.frames(in: bounds).panes[probe]
    {
      return PaneDrop(target: .along(side), lit: frame, dimmed: nil, full: false)
    }

    let frames = workspace.frames(in: bounds).panes

    guard let (pane, frame) = frames.min(by: { distance(point, $0.value) < distance(point, $1.value) }) else {
      return nil
    }

    let side = nearest(to: point, in: frame) { length in
      min(max(length / 4, zoneDepth.lowerBound), zoneDepth.upperBound)
    }

    guard let side else { return PaneDrop(target: .onto(pane), lit: frame, dimmed: nil, full: false) }

    guard let split = workspace.splitting(pane, side, new: probe, in: bounds)?.frames(in: bounds).panes,
      let lit = split[probe]
    else {
      return PaneDrop(
        target: .onto(pane), lit: frame, dimmed: nil, full: workspace.panes.count >= PaneLimits.shared.panes)
    }

    return PaneDrop(target: .beside(pane, side), lit: lit, dimmed: split[pane], full: false)
  }

  private static func nearest(to point: CGPoint, in frame: CGRect, within reach: (Double) -> Double) -> PaneSide? {
    let gaps: [(side: PaneSide, gap: Double, length: Double)] = [
      (.left, point.x - frame.minX, frame.width), (.right, frame.maxX - point.x, frame.width),
      (.up, point.y - frame.minY, frame.height), (.down, frame.maxY - point.y, frame.height),
    ]

    return gaps.filter { $0.gap < reach($0.length) }.min { $0.gap < $1.gap }?.side
  }

  private static func distance(_ point: CGPoint, _ frame: CGRect) -> Double {
    let x = max(frame.minX - point.x, 0, point.x - frame.maxX)
    let y = max(frame.minY - point.y, 0, point.y - frame.maxY)

    return hypot(x, y)
  }
}
