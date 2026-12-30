import CoreGraphics
import Foundation

public enum SvgPath {
  // oxlint-disable-next-line visor/comments -- says what callers get for a broken path
  /// The drawing in a path's `d`, up to the first part it can't read, as browsers do.
  public static func path(_ d: String) -> CGPath {
    let path = CGMutablePath()
    var reader = SvgPathReader(d)
    var cursor = Cursor()

    while let command = reader.nextCommand(repeating: cursor.repeating),
      addSegment(command, reader: &reader, cursor: &cursor, path: path)
    {}

    return path
  }

  public static func numbers(_ text: String) -> [Double] {
    var result: [Double] = []
    var reader = SvgPathReader(text)

    while let value = reader.nextNumber() { result.append(value) }

    return result
  }

  private struct Cursor {
    var current = CGPoint.zero
    var start = CGPoint.zero
    var cubicControl: CGPoint?
    var quadControl: CGPoint?
    var repeating: Character?

    mutating func move(to point: CGPoint, cubic: CGPoint? = nil, quad: CGPoint? = nil) {
      current = point
      cubicControl = cubic
      quadControl = quad
    }

    func mirrored(_ control: CGPoint?) -> CGPoint {
      control.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
    }
  }

  private static func addSegment(
    _ command: Character, reader: inout SvgPathReader, cursor: inout Cursor, path: CGMutablePath
  ) -> Bool {
    let relative = command.isLowercase
    let origin = relative ? cursor.current : .zero

    func nextPoint() -> CGPoint? {
      guard let x = reader.nextNumber(), let y = reader.nextNumber() else { return nil }

      return CGPoint(x: origin.x + x, y: origin.y + y)
    }

    cursor.repeating = command

    switch command.uppercased() {
    case "M":
      guard let point = nextPoint() else { return false }
      path.move(to: point)
      cursor.move(to: point)
      cursor.start = point
      cursor.repeating = relative ? "l" : "L"
    case "L":
      guard let point = nextPoint() else { return false }
      path.addLine(to: point)
      cursor.move(to: point)
    case "H":
      guard let x = reader.nextNumber() else { return false }
      cursor.move(to: CGPoint(x: origin.x + x, y: cursor.current.y))
      path.addLine(to: cursor.current)
    case "V":
      guard let y = reader.nextNumber() else { return false }
      cursor.move(to: CGPoint(x: cursor.current.x, y: origin.y + y))
      path.addLine(to: cursor.current)
    case "C":
      guard let first = nextPoint(), let second = nextPoint(), let end = nextPoint() else { return false }
      path.addCurve(to: end, control1: first, control2: second)
      cursor.move(to: end, cubic: second)
    case "S":
      guard let second = nextPoint(), let end = nextPoint() else { return false }
      path.addCurve(to: end, control1: cursor.mirrored(cursor.cubicControl), control2: second)
      cursor.move(to: end, cubic: second)
    case "Q":
      guard let control = nextPoint(), let end = nextPoint() else { return false }
      path.addQuadCurve(to: end, control: control)
      cursor.move(to: end, quad: control)
    case "T":
      guard let end = nextPoint() else { return false }
      let control = cursor.mirrored(cursor.quadControl)
      path.addQuadCurve(to: end, control: control)
      cursor.move(to: end, quad: control)
    case "A":
      guard let rx = reader.nextNumber(), let ry = reader.nextNumber(),
        let rotation = reader.nextNumber(), let largeArc = reader.nextFlag(), let sweep = reader.nextFlag(),
        let end = nextPoint()
      else { return false }
      addArc(
        to: path, from: cursor.current, to: end, rx: rx, ry: ry,
        rotationDegrees: rotation, largeArc: largeArc, sweep: sweep)
      cursor.move(to: end)
    case "Z":
      path.closeSubpath()
      cursor.move(to: cursor.start)
      cursor.repeating = nil
    default:
      return false
    }

    return true
  }

  private static func addArc(
    to path: CGMutablePath, from start: CGPoint, to end: CGPoint,
    rx rawRx: Double, ry rawRy: Double, rotationDegrees: Double, largeArc: Bool, sweep: Bool
  ) {
    guard start != end else { return }

    var rx = abs(rawRx)
    var ry = abs(rawRy)
    guard rx > 0 && ry > 0 else {
      path.addLine(to: end)
      return
    }

    let phi = rotationDegrees * .pi / 180
    let cosPhi = cos(phi)
    let sinPhi = sin(phi)
    let dx2 = (start.x - end.x) / 2
    let dy2 = (start.y - end.y) / 2
    let x1p = cosPhi * dx2 + sinPhi * dy2
    let y1p = -sinPhi * dx2 + cosPhi * dy2

    let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if lambda > 1 {
      let factor = sqrt(lambda)
      rx *= factor
      ry *= factor
    }

    let rx2 = rx * rx
    let ry2 = ry * ry
    let x1p2 = x1p * x1p
    let y1p2 = y1p * y1p
    let num = max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
    let den = rx2 * y1p2 + ry2 * x1p2
    let root = den > 0 ? sqrt(num / den) : 0
    let sign = (largeArc == sweep) ? -1.0 : 1.0
    let cxp = sign * root * (rx * y1p / ry)
    let cyp = sign * root * (-ry * x1p / rx)

    let cx = cosPhi * cxp - sinPhi * cyp + (start.x + end.x) / 2
    let cy = sinPhi * cxp + cosPhi * cyp + (start.y + end.y) / 2

    let startAngle = atan2((y1p - cyp) / ry, (x1p - cxp) / rx)
    var delta = atan2((-y1p - cyp) / ry, (-x1p - cxp) / rx) - startAngle

    if !sweep && delta > 0 { delta -= 2 * .pi }
    if sweep && delta < 0 { delta += 2 * .pi }

    path.addRelativeArc(
      center: .zero, radius: 1, startAngle: startAngle, delta: delta,
      transform: CGAffineTransform(translationX: cx, y: cy).rotated(by: phi).scaledBy(x: rx, y: ry))
  }
}

private struct SvgPathReader {
  private let chars: [Character]
  private var index = 0

  init(_ text: String) {
    chars = Array(text)
  }

  private mutating func skipSeparators() {
    while index < chars.count && (chars[index].isWhitespace || chars[index] == ",") {
      index += 1
    }
  }

  mutating func nextCommand(repeating previous: Character?) -> Character? {
    skipSeparators()
    guard index < chars.count else { return nil }

    let ch = chars[index]
    guard ch.isLetter else { return previous }

    index += 1

    return ch
  }

  mutating func nextFlag() -> Bool? {
    skipSeparators()
    guard index < chars.count else { return nil }

    let ch = chars[index]
    if ch == "0" || ch == "1" {
      index += 1
      return ch == "1"
    }

    return nil
  }

  mutating func nextNumber() -> Double? {
    skipSeparators()
    guard index < chars.count else { return nil }

    let start = index
    var seenDot = false
    var seenExp = false

    if chars[index] == "+" || chars[index] == "-" { index += 1 }

    while index < chars.count {
      let ch = chars[index]
      if ch.isNumber {
        index += 1
      } else if ch == ".", !seenDot, !seenExp {
        seenDot = true
        index += 1
      } else if ch == "e" || ch == "E", !seenExp, index > start {
        seenExp = true
        index += 1
        if index < chars.count && (chars[index] == "+" || chars[index] == "-") { index += 1 }
      } else {
        break
      }
    }

    guard index > start else { return nil }
    return Double(String(chars[start..<index]))
  }
}
