import CoreGraphics
import Foundation

public enum PaneDropTarget: Hashable, Sendable {
  case beside(PaneID, PaneSide)
  case onto(PaneID)
  case along(PaneSide)
}

public struct PaneDropIndex: Sendable {
  public let workspace: PaneWorkspace
  public let bounds: CGRect
  public let panes: [PaneID: CGRect]

  public init(workspace: PaneWorkspace, bounds: CGRect) {
    self.workspace = workspace
    self.bounds = bounds
    panes = workspace.maximized == nil ? workspace.frames(in: bounds).panes : [:]
  }

  public func find(at point: CGPoint) -> PaneDrop? {
    guard bounds.contains(point) else { return nil }

    if let maximized = workspace.maximized {
      return PaneDrop(target: .onto(maximized), lit: bounds, full: false)
    }

    if let side = PaneDrop.nearest(to: point, in: bounds, within: { _ in PaneDrop.edgeReach }),
      let along = resolveAlong(side)
    {
      return along
    }

    guard
      let (pane, frame) = panes.min(by: {
        PaneDrop.distanceSquared(point, $0.value) < PaneDrop.distanceSquared(point, $1.value)
      })
    else { return nil }

    let side = PaneDrop.nearest(to: point, in: frame) { length in
      min(max(length / 4, PaneDrop.zoneDepth.lowerBound), PaneDrop.zoneDepth.upperBound)
    }

    guard let side else { return PaneDrop(target: .onto(pane), lit: frame, full: false) }

    return resolveBeside(pane, side, frame: frame)
  }

  private func resolveAlong(_ side: PaneSide) -> PaneDrop? {
    let probe = PaneID()

    return workspace.splittingRoot(side, new: probe, in: bounds)?.frames(in: bounds).panes[probe]
      .map { PaneDrop(target: .along(side), lit: $0, full: false) }
  }

  private func resolveBeside(_ pane: PaneID, _ side: PaneSide, frame: CGRect) -> PaneDrop {
    let probe = PaneID()

    guard let lit = workspace.splitting(pane, side, new: probe, in: bounds)?.frames(in: bounds).panes[probe] else {
      return PaneDrop(target: .onto(pane), lit: frame, full: workspace.panes.count >= PaneLimits.shared.panes)
    }

    return PaneDrop(target: .beside(pane, side), lit: lit, full: false)
  }
}

public struct PaneDrop: Equatable, Sendable {
  public static let edgeReach = 24.0
  public static let zoneDepth = 56.0...220.0

  public let target: PaneDropTarget
  public let lit: CGRect
  public let full: Bool

  public static func find(at point: CGPoint, in workspace: PaneWorkspace, bounds: CGRect) -> PaneDrop? {
    PaneDropIndex(workspace: workspace, bounds: bounds).find(at: point)
  }

  fileprivate static func nearest(to point: CGPoint, in frame: CGRect, within reach: (Double) -> Double) -> PaneSide? {
    let gaps: [(side: PaneSide, gap: Double, length: Double)] = [
      (.left, point.x - frame.minX, frame.width), (.right, frame.maxX - point.x, frame.width),
      (.up, point.y - frame.minY, frame.height), (.down, frame.maxY - point.y, frame.height),
    ]

    return gaps.filter { $0.gap < reach($0.length) }.min { $0.gap < $1.gap }?.side
  }

  fileprivate static func distanceSquared(_ point: CGPoint, _ frame: CGRect) -> Double {
    let x = max(frame.minX - point.x, 0, point.x - frame.maxX)
    let y = max(frame.minY - point.y, 0, point.y - frame.maxY)

    return x * x + y * y
  }
}
