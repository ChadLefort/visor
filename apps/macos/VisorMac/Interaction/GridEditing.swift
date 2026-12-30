import SwiftUI

nonisolated struct ResizeCorner: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()

    path.move(to: CGPoint(x: rect.maxX, y: rect.minY))
    path.addQuadCurve(
      to: CGPoint(x: rect.minX, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))

    return path
  }
}

extension KeyPress {
  var gridStep: (x: Int, y: Int) {
    switch key {
    case .leftArrow: (-1, 0)
    case .rightArrow: (1, 0)
    case .upArrow: (0, -1)
    default: (0, 1)
    }
  }
}
