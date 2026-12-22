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
  private var alongCache: [PaneSide: PaneDrop?] = [:]
  private var targetCache: [PaneDropTarget: PaneDrop?] = [:]

  public init(workspace: PaneWorkspace, bounds: CGRect) {
    self.workspace = workspace
    self.bounds = bounds
    panes = workspace.maximized == nil ? workspace.frames(in: bounds).panes : [:]
  }

  public mutating func find(at point: CGPoint) -> PaneDrop? {
    guard bounds.contains(point) else { return nil }

    if let maximized = workspace.maximized {
      return PaneDrop(target: .onto(maximized), lit: bounds, dimmed: nil, full: false)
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

    guard let side else { return PaneDrop(target: .onto(pane), lit: frame, dimmed: nil, full: false) }

    return resolveBeside(pane, side, frame: frame)
  }

  private mutating func resolveAlong(_ side: PaneSide) -> PaneDrop? {
    if let cached = alongCache[side] { return cached }

    let probe = PaneID()
    let resolved: PaneDrop? =
      workspace.splittingRoot(side, new: probe, in: bounds)?.frames(in: bounds).panes[probe]
      .map { PaneDrop(target: .along(side), lit: $0, dimmed: nil, full: false) }

    alongCache[side] = resolved

    return resolved
  }

  private mutating func resolveBeside(_ pane: PaneID, _ side: PaneSide, frame: CGRect) -> PaneDrop? {
    let key = PaneDropTarget.beside(pane, side)

    if let cached = targetCache[key] { return cached }

    let probe = PaneID()
    let resolved: PaneDrop =
      if let split = workspace.splitting(pane, side, new: probe, in: bounds)?.frames(in: bounds).panes,
        let lit = split[probe]
      {
        PaneDrop(target: key, lit: lit, dimmed: split[pane], full: false)
      } else {
        PaneDrop(target: .onto(pane), lit: frame, dimmed: nil, full: workspace.panes.count >= PaneLimits.shared.panes)
      }

    targetCache[key] = resolved

    return resolved
  }
}

public struct PaneDrop: Equatable, Sendable {
  public static let edgeReach = 24.0
  public static let zoneDepth = 56.0...220.0

  public let target: PaneDropTarget
  public let lit: CGRect
  public let dimmed: CGRect?
  public let full: Bool

  public static func find(at point: CGPoint, in workspace: PaneWorkspace, bounds: CGRect) -> PaneDrop? {
    var index = PaneDropIndex(workspace: workspace, bounds: bounds)

    return index.find(at: point)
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
