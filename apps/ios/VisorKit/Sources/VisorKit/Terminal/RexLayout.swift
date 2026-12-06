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
}

extension RexSessions.Pane {
  var area: [Double] { rect.count == 4 ? rect : [0, 0, 1, 1] }

  public func frame(in size: CGSize) -> CGRect {
    CGRect(
      x: area[0] * size.width, y: area[1] * size.height, width: area[2] * size.width, height: area[3] * size.height)
  }
}
