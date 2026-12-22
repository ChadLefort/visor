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
      return a["d"].map { Path(SvgPath.path($0)) }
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
      let coords = SvgPath.numbers(raw)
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
}
