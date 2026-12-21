import SwiftUI
import VisorKit

struct FrameIconView: View {
  let name: String
  var size: CGFloat = 16

  var body: some View {
    if let spec = FrameRules.server.icon(named: name) {
      FrameSvgCanvas(elements: spec.elements, viewBox: CGSize(width: 24, height: 24), defaultStroke: nil)
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    } else {
      Image(systemName: "square.grid.2x2")
        .font(.system(size: size * 0.85))
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
  }
}

struct FrameWeatherIconView: View {
  let condition: String
  var size: CGFloat = 16

  var body: some View {
    let spec = FrameCardMetrics.conditionSpec(condition)
    let rules = FrameRules.server
    let nodes = rules.weatherGlyphs[spec.icon] ?? []
    let parts = rules.weatherGlyphParts[spec.icon]
    let mainColor = FrameColorParse.color(rules.weatherColors[spec.tone] ?? "#c9ced6")

    Canvas { context, canvasSize in
      let scale = min(canvasSize.width / 24, canvasSize.height / 24)
      context.scaleBy(x: scale, y: scale)

      if let parts, parts.tones.count >= 2 {
        let firstColor = FrameColorParse.color(rules.weatherColors[parts.tones[0]] ?? "#c9ced6")
        let secondColor = FrameColorParse.color(rules.weatherColors[parts.tones[1]] ?? "#c9ced6")
        let split = min(parts.at, nodes.count)

        for element in nodes[..<split] {
          FrameSvgDraw.stroke(element, in: &context, color: firstColor)
        }
        for element in nodes[split...] {
          FrameSvgDraw.stroke(element, in: &context, color: secondColor)
        }
      } else {
        for element in nodes {
          FrameSvgDraw.stroke(element, in: &context, color: mainColor)
        }
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

struct FrameWeatherBackdropView: View {
  let condition: String
  let night: Bool
  let artWidth: CGFloat

  var body: some View {
    if let spec = FrameCardMetrics.backdropSpec(condition: condition, night: night) {
      let ground = spec.shapes.filter(Self.isGround)
      let shapes = spec.shapes.filter { !Self.isGround($0) }

      ZStack(alignment: .bottomTrailing) {
        FrameColorParse.color(spec.sky)

        Canvas { context, size in
          context.scaleBy(x: size.width / 296, y: size.height / 200)
          for element in ground { FrameSvgDraw.paint(element, in: &context) }
        }

        if artWidth > 0 {
          Canvas { context, size in
            let scale = min(size.width / 296, size.height / 200)
            let dx = size.width - 296 * scale
            let dy = size.height - 200 * scale
            context.translateBy(x: dx, y: dy)
            context.scaleBy(x: scale, y: scale)
            for element in shapes { FrameSvgDraw.paint(element, in: &context) }
          }
          .frame(width: artWidth)
        }
      }
      .accessibilityHidden(true)
    }
  }

  private static func isGround(_ element: FrameSvgElement) -> Bool {
    element.tag == "path" && (element.attrs["d"] ?? "").hasPrefix("M0 ")
  }
}

struct FrameCardIconView: View {
  let kind: String
  var customIcon: String?
  var entityKind: String?
  var condition: String?
  var size: CGFloat = 16

  var body: some View {
    if let customIcon {
      FrameIconView(name: customIcon, size: size)
    } else if kind.hasPrefix("weather-") {
      FrameWeatherIconView(condition: condition ?? "partlycloudy", size: size)
    } else {
      Image(systemName: Self.symbol(kind: kind, entityKind: entityKind))
        .font(.system(size: size * 0.88))
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
  }

  static func symbol(kind: String, entityKind: String?) -> String {
    if kind == "entity" {
      return entitySymbol(entityKind ?? "switch")
    }

    switch kind {
    case "needs": return "exclamationmark.shield"
    case "events", "calendar": return "calendar"
    case "working": return "waveform.path.ecg"
    case "todos": return "checklist"
    case "clock": return "clock"
    case "camera": return "video"
    case "server": return "server.rack"
    case "containers": return "shippingbox"
    default: return "clock"
    }
  }

  static func entitySymbol(_ entityKind: String) -> String {
    switch entityKind {
    case "light": return "lightbulb"
    case "switch": return "switch.2"
    case "fan": return "fan"
    case "climate": return "thermometer.medium"
    case "lock": return "lock"
    case "cover": return "arrow.up.arrow.down"
    case "media": return "tv"
    case "scene": return "sparkles"
    case "sensor": return "gauge.with.dots.needle.bottom.50percent"
    case "binary_sensor": return "circle.inset.filled"
    case "camera": return "video"
    case "vacuum": return "cpu"
    case "alarm": return "checkmark.shield"
    case "person": return "person"
    default: return "switch.2"
    }
  }
}

private struct FrameSvgCanvas: View {
  let elements: [FrameSvgElement]
  let viewBox: CGSize
  let defaultStroke: Color?

  var body: some View {
    Canvas { context, size in
      let scale = min(size.width / viewBox.width, size.height / viewBox.height)
      context.scaleBy(x: scale, y: scale)

      for element in elements {
        if let defaultStroke {
          FrameSvgDraw.stroke(element, in: &context, color: defaultStroke)
        } else {
          FrameSvgDraw.strokeForeground(element, in: &context, shading: .foreground)
        }
      }
    }
  }
}

enum FrameColorParse {
  static func color(_ raw: String) -> Color {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)

    if trimmed.hasPrefix("rgba("), trimmed.hasSuffix(")") {
      let inner = trimmed.dropFirst(5).dropLast()
      let parts = inner.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }

      if parts.count == 4 {
        return Color(red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, opacity: parts[3])
      }
    }

    if let rgb = RGB(hex: trimmed) {
      return Color(
        red: Double(rgb.red) / 255,
        green: Double(rgb.green) / 255,
        blue: Double(rgb.blue) / 255
      )
    }

    return Palette.muted
  }
}

enum FrameSvgDraw {
  private static let strokeStyle = StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)

  static func stroke(_ element: FrameSvgElement, in context: inout GraphicsContext, color: Color) {
    guard let path = makePath(element) else { return }

    context.stroke(path, with: .color(color), style: strokeStyle)
  }

  static func strokeForeground(
    _ element: FrameSvgElement, in context: inout GraphicsContext, shading: GraphicsContext.Shading
  ) {
    guard let path = makePath(element) else { return }

    context.stroke(path, with: shading, style: strokeStyle)
  }

  static func paint(_ element: FrameSvgElement, in context: inout GraphicsContext) {
    guard let path = makePath(element) else { return }

    if let fill = element.attrs["fill"], fill != "none" {
      context.fill(path, with: .color(FrameColorParse.color(fill)))
    }

    if let stroke = element.attrs["stroke"], stroke != "none" {
      let width = Double(element.attrs["stroke-width"] ?? "2") ?? 2
      let style = StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round)
      context.stroke(path, with: .color(FrameColorParse.color(stroke)), style: style)
    }
  }

  private static func makePath(_ element: FrameSvgElement) -> Path? {
    let a = element.attrs

    switch element.tag {
    case "path":
      return a["d"].map(parsePath)
    case "circle":
      guard let cx = num(a["cx"]), let cy = num(a["cy"]), let r = num(a["r"]) else { return nil }
      return Path(ellipseIn: CGRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2))
    case "ellipse":
      guard let cx = num(a["cx"]), let cy = num(a["cy"]), let rx = num(a["rx"]), let ry = num(a["ry"]) else {
        return nil
      }
      return Path(ellipseIn: CGRect(x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2))
    case "rect":
      let x = num(a["x"]) ?? 0
      let y = num(a["y"]) ?? 0
      guard let w = num(a["width"]), let h = num(a["height"]) else { return nil }
      let rx = num(a["rx"]) ?? 0
      return Path(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerRadius: rx)
    case "line":
      guard let x1 = num(a["x1"]), let y1 = num(a["y1"]), let x2 = num(a["x2"]), let y2 = num(a["y2"]) else {
        return nil
      }
      var path = Path()
      path.move(to: CGPoint(x: x1, y: y1))
      path.addLine(to: CGPoint(x: x2, y: y2))
      return path
    case "polyline", "polygon":
      guard let raw = a["points"] else { return nil }
      let coords = scanNumbers(raw)
      guard coords.count >= 2 else { return nil }
      var path = Path()
      path.move(to: CGPoint(x: coords[0], y: coords[1]))
      var index = 2
      while index + 1 < coords.count {
        path.addLine(to: CGPoint(x: coords[index], y: coords[index + 1]))
        index += 2
      }
      if element.tag == "polygon" { path.closeSubpath() }
      return path
    default:
      return nil
    }
  }

  private static func num(_ raw: String?) -> Double? {
    raw.flatMap(Double.init)
  }

  private static func scanNumbers(_ text: String) -> [Double] {
    var result: [Double] = []
    var reader = SvgPathReader(text)
    while let value = reader.nextNumber() { result.append(value) }
    return result
  }

  private struct PathCursor {
    var current = CGPoint.zero
    var start = CGPoint.zero
    var lastControl: CGPoint?
    var lastCommand: Character = " "
  }

  static func parsePath(_ d: String) -> Path {
    var path = Path()
    var reader = SvgPathReader(d)
    var cursor = PathCursor()

    while let command = reader.nextCommand(previous: cursor.lastCommand) {
      let relative = command.isLowercase
      let upper = Character(command.uppercased())
      if upper == "M" {
        if let x = reader.nextNumber(), let y = reader.nextNumber() {
          let point = relative ? CGPoint(x: cursor.current.x + x, y: cursor.current.y + y) : CGPoint(x: x, y: y)
          path.move(to: point)
          cursor.current = point
          cursor.start = point
          cursor.lastControl = nil
          cursor.lastCommand = relative ? "l" : "L"
        }
        continue
      }
      applySegment(upper, relative: relative, reader: &reader, cursor: &cursor, path: &path)
      cursor.lastCommand = command
    }

    return path
  }

  private static func applySegment(
    _ upper: Character,
    relative: Bool,
    reader: inout SvgPathReader,
    cursor: inout PathCursor,
    path: inout Path
  ) {
    func pt(_ x: Double, _ y: Double) -> CGPoint {
      relative ? CGPoint(x: cursor.current.x + x, y: cursor.current.y + y) : CGPoint(x: x, y: y)
    }

    switch upper {
    case "L":
      guard let x = reader.nextNumber(), let y = reader.nextNumber() else { return }
      let point = pt(x, y)
      path.addLine(to: point)
      cursor.current = point
      cursor.lastControl = nil
    case "H":
      guard let x = reader.nextNumber() else { return }
      let point = CGPoint(x: relative ? cursor.current.x + x : x, y: cursor.current.y)
      path.addLine(to: point)
      cursor.current = point
      cursor.lastControl = nil
    case "V":
      guard let y = reader.nextNumber() else { return }
      let point = CGPoint(x: cursor.current.x, y: relative ? cursor.current.y + y : y)
      path.addLine(to: point)
      cursor.current = point
      cursor.lastControl = nil
    case "C":
      guard let x1 = reader.nextNumber(), let y1 = reader.nextNumber(),
        let x2 = reader.nextNumber(), let y2 = reader.nextNumber(),
        let x = reader.nextNumber(), let y = reader.nextNumber()
      else { return }
      let c2 = pt(x2, y2)
      let end = pt(x, y)
      path.addCurve(to: end, control1: pt(x1, y1), control2: c2)
      cursor.current = end
      cursor.lastControl = c2
    case "S":
      guard let x2 = reader.nextNumber(), let y2 = reader.nextNumber(),
        let x = reader.nextNumber(), let y = reader.nextNumber()
      else { return }
      let c1 =
        cursor.lastControl.map { CGPoint(x: 2 * cursor.current.x - $0.x, y: 2 * cursor.current.y - $0.y) }
        ?? cursor.current
      let c2 = pt(x2, y2)
      let end = pt(x, y)
      path.addCurve(to: end, control1: c1, control2: c2)
      cursor.current = end
      cursor.lastControl = c2
    case "Q":
      guard let x1 = reader.nextNumber(), let y1 = reader.nextNumber(),
        let x = reader.nextNumber(), let y = reader.nextNumber()
      else { return }
      let c1 = pt(x1, y1)
      let end = pt(x, y)
      path.addQuadCurve(to: end, control: c1)
      cursor.current = end
      cursor.lastControl = c1
    case "A":
      guard let rx = reader.nextNumber(), let ry = reader.nextNumber(),
        let rotation = reader.nextNumber(), let largeArc = reader.nextFlag(), let sweep = reader.nextFlag(),
        let x = reader.nextNumber(), let y = reader.nextNumber()
      else { return }
      let end = pt(x, y)
      addSvgArc(
        to: &path, from: cursor.current, to: end, rx: rx, ry: ry,
        rotationDegrees: rotation, largeArc: largeArc, sweep: sweep)
      cursor.current = end
      cursor.lastControl = nil
    case "Z":
      path.closeSubpath()
      cursor.current = cursor.start
      cursor.lastControl = nil
    default:
      break
    }
  }

  private static func addSvgArc(
    to path: inout Path, from start: CGPoint, to end: CGPoint,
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

    func angle(_ ux: Double, _ uy: Double, _ vx: Double, _ vy: Double) -> Double {
      let dot = ux * vx + uy * vy
      let len = sqrt(ux * ux + uy * uy) * sqrt(vx * vx + vy * vy)
      let clamped = min(max(len > 0 ? dot / len : 1, -1), 1)
      let base = acos(clamped)
      return (ux * vy - uy * vx) < 0 ? -base : base
    }

    let ux = (x1p - cxp) / rx
    let uy = (y1p - cyp) / ry
    let vx = (-x1p - cxp) / rx
    let vy = (-y1p - cyp) / ry
    let startAngle = angle(1, 0, ux, uy)
    var delta = angle(ux, uy, vx, vy)

    if !sweep && delta > 0 { delta -= 2 * .pi }
    if sweep && delta < 0 { delta += 2 * .pi }

    let segments = max(1, Int(ceil(abs(delta) / (.pi / 2))))
    let step = delta / Double(segments)
    let alpha = (4.0 / 3.0) * tan(step / 4.0)

    for index in 0..<segments {
      let a1 = startAngle + Double(index) * step
      let a2 = a1 + step
      let p1 = CGPoint(x: cos(a1), y: sin(a1))
      let p2 = CGPoint(x: cos(a2), y: sin(a2))
      let c1Unit = CGPoint(x: p1.x - alpha * p1.y, y: p1.y + alpha * p1.x)
      let c2Unit = CGPoint(x: p2.x + alpha * p2.y, y: p2.y - alpha * p2.x)

      func mapPoint(_ unit: CGPoint) -> CGPoint {
        let sx = unit.x * rx
        let sy = unit.y * ry
        return CGPoint(x: cosPhi * sx - sinPhi * sy + cx, y: sinPhi * sx + cosPhi * sy + cy)
      }

      path.addCurve(to: mapPoint(p2), control1: mapPoint(c1Unit), control2: mapPoint(c2Unit))
    }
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

  mutating func nextCommand(previous: Character) -> Character? {
    skipSeparators()
    guard index < chars.count else { return nil }

    let ch = chars[index]
    if ch.isLetter {
      index += 1
      return ch
    }

    guard previous != " " else { return nil }
    return previous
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
