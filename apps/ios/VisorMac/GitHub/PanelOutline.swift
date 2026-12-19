import SwiftUI

nonisolated struct PanelOutline: Shape {
  enum Cap { case top, bottom, none }

  let cap: Cap
  var radius: CGFloat = 0

  func path(in rect: CGRect) -> Path {
    let inset = rect.insetBy(dx: 0.5, dy: 0.5)
    let left = inset.minX
    let right = inset.maxX
    var path = Path()

    switch cap {
    case .none:
      path.move(to: CGPoint(x: left, y: rect.minY))
      path.addLine(to: CGPoint(x: left, y: rect.maxY))
      path.move(to: CGPoint(x: right, y: rect.minY))
      path.addLine(to: CGPoint(x: right, y: rect.maxY))
    case .top:
      path.move(to: CGPoint(x: left, y: rect.maxY))
      path.addArc(
        tangent1End: CGPoint(x: left, y: inset.minY), tangent2End: CGPoint(x: right, y: inset.minY), radius: radius)
      path.addArc(
        tangent1End: CGPoint(x: right, y: inset.minY), tangent2End: CGPoint(x: right, y: rect.maxY), radius: radius)
      path.addLine(to: CGPoint(x: right, y: rect.maxY))
    case .bottom:
      path.move(to: CGPoint(x: left, y: rect.minY))
      path.addArc(
        tangent1End: CGPoint(x: left, y: inset.maxY), tangent2End: CGPoint(x: right, y: inset.maxY), radius: radius)
      path.addArc(
        tangent1End: CGPoint(x: right, y: inset.maxY), tangent2End: CGPoint(x: right, y: rect.minY), radius: radius)
      path.addLine(to: CGPoint(x: right, y: rect.minY))
    }

    return path
  }
}
