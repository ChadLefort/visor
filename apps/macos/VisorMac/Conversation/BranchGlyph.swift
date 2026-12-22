import SwiftUI

extension Image {
  // oxlint-disable-next-line visor/comments -- SF Symbols has no git branch symbol
  /// SF Symbols has no git branch glyph.
  static var gitBranch: Image {
    Image(size: CGSize(width: 18, height: 18), label: Text("Branch")) { context in
      let unit: CGFloat = 18 / 24
      let point = { (x: CGFloat, y: CGFloat) in CGPoint(x: x * unit, y: y * unit) }
      var path = Path()

      for (x, y) in [(6.0, 6.0), (6.0, 18.0), (18.0, 8.0)] {
        path.addEllipse(in: CGRect(x: (x - 2) * unit, y: (y - 2) * unit, width: 4 * unit, height: 4 * unit))
      }

      path.move(to: point(6, 8))
      path.addLine(to: point(6, 16))
      path.move(to: point(18, 10))
      path.addCurve(to: point(7.6, 16.4), control1: point(18, 14), control2: point(12, 14.5))

      context.stroke(path, with: .foreground, style: StrokeStyle(lineWidth: 1.7 * unit, lineCap: .round))
    }
  }
}
