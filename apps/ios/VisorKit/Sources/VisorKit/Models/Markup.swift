import CoreGraphics
import CoreText
import Foundation
import ImageIO

/// What the owner marks a picture with before sending it.
public enum MarkupTool: String, CaseIterable, Sendable {
  case arrow, rectangle, ellipse, pen, label
}

/// A mark drawn over a picture, in the picture's own pixels with the origin at its top left.
public enum MarkupShape: Sendable, Equatable {
  case arrow(from: CGPoint, to: CGPoint)
  case rectangle(CGRect)
  case ellipse(CGRect)
  case pen([CGPoint])
  /// Text centered on `at`, clamped inside the picture's edges when drawn.
  case label(String, at: CGPoint)

  /// The mark a drag with `tool` makes along `points`, or none for one shorter than `minimum` or a
  /// label, which a tap places instead.
  public static func dragged(_ tool: MarkupTool, along points: [CGPoint], minimum: CGFloat) -> MarkupShape? {
    guard let first = points.first, let last = points.last, hypot(last.x - first.x, last.y - first.y) >= minimum
    else { return tool == .pen && points.count > 1 ? .pen(points) : nil }

    let box = CGRect(x: first.x, y: first.y, width: last.x - first.x, height: last.y - first.y).standardized

    switch tool {
    case .arrow: return .arrow(from: first, to: last)
    case .rectangle: return .rectangle(box)
    case .ellipse: return .ellipse(box)
    case .pen: return .pen(points)
    case .label: return nil
    }
  }

  /// The red outline it's drawn with, the same on screen and in the sent picture. A label is text
  /// and has none.
  func path(_ style: MarkupStyle) -> CGPath? {
    switch self {
    case .arrow(let from, let to): return Self.arrow(from, to, head: style.lineWidth * 4)
    case .rectangle(let box): return CGPath(rect: box, transform: nil)
    case .ellipse(let box): return CGPath(ellipseIn: box, transform: nil)
    case .pen(let points):
      let path = CGMutablePath()

      path.addLines(between: points)

      return path
    case .label: return nil
    }
  }

  private static func arrow(_ from: CGPoint, _ to: CGPoint, head: CGFloat) -> CGPath {
    let path = CGMutablePath()
    let angle = atan2(to.y - from.y, to.x - from.x)
    let spread = CGFloat.pi / 7

    path.move(to: from)
    path.addLine(to: to)

    for side in [angle + .pi - spread, angle + .pi + spread] {
      path.move(to: to)
      path.addLine(to: CGPoint(x: to.x + head * cos(side), y: to.y + head * sin(side)))
    }

    return path
  }
}

/// How marks look on a picture: red, with lines and text sized to the picture so they read the same on
/// a screenshot and a camera photo.
public struct MarkupStyle: Sendable {
  public let lineWidth: CGFloat
  let fontSize: CGFloat

  public init(size: CGSize) {
    let side = max(size.width, size.height)

    lineWidth = max(3, (side * 0.006).rounded())
    fontSize = max(16, (side * 0.035).rounded())
  }

  public static var red: CGColor { CGColor(srgbRed: 1, green: 0.231, blue: 0.188, alpha: 1) }

  /// Draws `marks` into a top-left-origin context sized in the picture's own pixels, shared by the
  /// live editor canvas and the saved JPEG so they match pixel for pixel.
  public static func draw(_ marks: [MarkupShape], in context: CGContext, size: CGSize) {
    let style = MarkupStyle(size: size)

    context.saveGState()
    defer { context.restoreGState() }

    context.setStrokeColor(red)
    context.setLineWidth(style.lineWidth)
    context.setLineCap(.round)
    context.setLineJoin(.round)

    for mark in marks {
      if let path = mark.path(style) {
        context.addPath(path)
        context.strokePath()
      } else if case .label(let text, let at) = mark {
        drawLabel(text, at: at, in: context, size: size, style: style)
      }
    }
  }

  private func font() -> CTFont {
    CTFontCreateUIFontForLanguage(.emphasizedSystem, fontSize, nil)
      ?? CTFontCreateWithName("Helvetica-Bold" as CFString, fontSize, nil)
  }

  private static func drawLabel(
    _ text: String, at point: CGPoint, in context: CGContext, size: CGSize, style: MarkupStyle
  ) {
    let line = CTLineCreateWithAttributedString(
      NSAttributedString(
        string: text,
        attributes: [
          NSAttributedString.Key(kCTFontAttributeName as String): style.font(),
          NSAttributedString.Key(kCTForegroundColorAttributeName as String): red,
        ]))

    var ascent: CGFloat = 0
    var descent: CGFloat = 0
    let width = CTLineGetTypographicBounds(line, &ascent, &descent, nil)
    let margin = style.lineWidth * 2
    let x = min(max(point.x - width / 2, margin), max(margin, size.width - width - margin))
    let baseline = min(
      max(point.y + (ascent - descent) / 2, margin + ascent),
      max(margin + ascent, size.height - margin - descent))

    // The context is flipped for the marks, so the text is flipped back to read upright.
    context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    context.textPosition = CGPoint(x: x, y: baseline)
    CTLineDraw(line, context)
  }
}

extension ImageAttachment {
  /// The picture as marks are drawn over it, turned the way its camera held it.
  public func picture() -> CGImage? {
    bytes.flatMap { CGImageSourceCreateWithData($0 as CFData, nil) }.flatMap {
      Self.thumbnail($0, side: Self.longestSide)
    }
  }

  /// This picture with `marks` drawn over it, encoded as any sent picture is.
  public func markedUp(_ marks: [MarkupShape]) -> ImageAttachment? {
    guard let image = picture(), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }

    let size = CGSize(width: image.width, height: image.height)

    guard
      let context = CGContext(
        data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
        space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }

    context.draw(image, in: CGRect(origin: .zero, size: size))
    // Marks measure from the top left, as the screen does.
    context.translateBy(x: 0, y: size.height)
    context.scaleBy(x: 1, y: -1)
    MarkupStyle.draw(marks, in: context, size: size)

    return context.makeImage().flatMap(Self.encoded)
  }
}
