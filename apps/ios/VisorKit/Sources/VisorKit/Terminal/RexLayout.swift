import CoreGraphics

extension RexSessions.Window {
  public var stacked: [RexSessions.Pane] { panes.filter { !$0.floating } + panes.filter(\.floating) }

  public var readingOrder: [RexSessions.Pane] {
    let rowTolerance = 0.05
    var rows: [[RexSessions.Pane]] = []

    for pane in panes.filter({ !$0.floating }).sorted(by: { $0.area[1] < $1.area[1] }) {
      if let top = rows.last?.first?.area[1], pane.area[1] - top <= rowTolerance {
        rows[rows.count - 1].append(pane)
      } else {
        rows.append([pane])
      }
    }

    return rows.flatMap { $0.sorted { $0.area[0] < $1.area[0] } } + panes.filter(\.floating)
  }

  public func pane(from block: String, step: Int) -> RexSessions.Pane? {
    let order = readingOrder

    guard let index = order.firstIndex(where: { $0.id == block }), order.indices.contains(index + step) else {
      return nil
    }

    return order[index + step]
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
