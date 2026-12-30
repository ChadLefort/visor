import CoreGraphics

extension RexSessions.Window {
  public var stacked: [RexSessions.Pane] { panes.filter { !$0.floating } + panes.filter(\.floating) }

  public func pane(from block: String, step: Int) -> RexSessions.Pane? {
    guard let index = panes.firstIndex(where: { $0.id == block }), panes.indices.contains(index + step) else {
      return nil
    }

    return panes[index + step]
  }

  public func pane(at point: CGPoint, in size: CGSize) -> RexSessions.Pane? {
    stacked.last { $0.frame(in: size).contains(point) }
  }

  public func resolvedFrames(in bounds: CGRect, gap: Double = 8) -> [String: CGRect] {
    if panes.count == 1, let only = panes.first { return [only.id: bounds] }

    if let zoomed, panes.contains(where: { $0.id == zoomed }) { return [zoomed: bounds] }

    var result: [String: CGRect] = [:]
    let tiled = panes.filter { !$0.floating }
    let tiledIDs = Set(tiled.map(\.id))

    if let pruned = layout?.filtering(tiledIDs.contains) {
      for (id, frame) in pruned.frames(in: bounds, gap: gap) { result[id] = frame }
    }

    for pane in tiled where result[pane.id] == nil {
      let frame = pane.frame(in: bounds.size).offsetBy(dx: bounds.minX, dy: bounds.minY)

      result[pane.id] = gap > 0 && tiled.count > 1 ? frame.insetBy(dx: gap / 2, dy: gap / 2) : frame
    }

    for pane in panes where pane.floating {
      result[pane.id] = pane.frame(in: bounds.size).offsetBy(dx: bounds.minX, dy: bounds.minY)
    }

    return result
  }

  public func neighbor(
    of block: String, _ side: PaneSide, in bounds: CGRect = CGRect(x: 0, y: 0, width: 1000, height: 1000),
    recent: [String] = []
  ) -> String? {
    PaneFrames.neighbor(of: block, side, in: resolvedFrames(in: bounds, gap: 0), recent: recent)
  }

  public func entryPane(
    from edge: PaneSide, in bounds: CGRect = CGRect(x: 0, y: 0, width: 1000, height: 1000),
    recent: [String] = []
  ) -> String? {
    let frames = resolvedFrames(in: bounds, gap: 0)

    guard !frames.isEmpty else { return nil }

    let score: (CGRect) -> Double = { frame in
      switch edge {
      case .left: frame.minX
      case .right: bounds.maxX - frame.maxX
      case .up: frame.minY
      case .down: bounds.maxY - frame.maxY
      }
    }
    let best = frames.values.map(score).min() ?? 0
    let onEdge = panes.filter { pane in
      guard let frame = frames[pane.id] else { return false }

      return score(frame) - best < 1
    }

    return onEdge.min { (recent.firstIndex(of: $0.id) ?? .max) < (recent.firstIndex(of: $1.id) ?? .max) }?.id ?? shown
  }
}

extension RexSessions.Pane {
  var area: [Double] { rect.count == 4 ? rect : [0, 0, 1, 1] }

  public func frame(in size: CGSize) -> CGRect {
    CGRect(
      x: area[0] * size.width, y: area[1] * size.height, width: area[2] * size.width, height: area[3] * size.height)
  }
}
