import SwiftUI
import VisorKit

struct MascotMark: View {
  var glow: Color = Palette.accent
  var look: CGPoint = .zero
  var lit = true
  var halo: Double = 1
  var lid = 0

  nonisolated static let lookingRight = CGPoint(x: 3, y: 0)

  var body: some View {
    Canvas(rendersAsynchronously: false) { context, size in
      let pixel = min(size.width, size.height) / 64
      let origin = CGPoint(x: (size.width - pixel * 64) / 2, y: (size.height - pixel * 64) / 2)
      let dx = Int(look.x)
      let dy = Int(look.y)

      func fill(_ cells: [MascotLayer.Cell], _ color: Color) {
        var path = Path()

        for cell in cells {
          path.addRect(
            CGRect(
              x: origin.x + CGFloat(cell.x) * pixel, y: origin.y + CGFloat(cell.y) * pixel, width: pixel, height: pixel)
          )
        }

        context.fill(path, with: .color(color))
      }

      for layer in MascotLayer.body { fill(layer.cells, layer.ink ?? glow) }

      fill(MascotLayer.lens, MascotLayer.void)

      if lit {
        let moved = MascotLayer.pupil.map { MascotLayer.Cell(x: $0.x + dx, y: $0.y + dy) }

        fill(moved.filter { MascotLayer.lensSet.contains($0) }, glow)
      }

      fill(MascotLayer.glint, MascotLayer.shell)

      if lid > 0 {
        let edge = MascotLayer.lensTop + lid - 1

        fill(MascotLayer.lens.filter { $0.y < edge }, MascotLayer.shell)
        fill(MascotLayer.lens.filter { $0.y == edge }, MascotLayer.hollow)
      }
    }
    .aspectRatio(1, contentMode: .fit)
    .modifier(MascotGlow(glow: glow, halo: halo))
    .accessibilityHidden(true)
  }
}

struct StillMascot: View {
  let size: CGFloat
  var glows = true
  @Environment(\.displayScale) private var scale
  @Environment(\.accessibilityReduceTransparency) private var plain

  @MainActor private static var drawn: (theme: VisorTheme, images: [Shape: CGImage])?

  private struct Shape: Hashable {
    let size: CGFloat
    let scale: CGFloat
    let glows: Bool
  }

  var body: some View {
    let bleed = (size * 0.25).rounded(.up)

    Group {
      if let image = Self.image(Shape(size: size, scale: scale, glows: glows && !plain), bleed: bleed) {
        Image(decorative: image, scale: scale)
      } else {
        Color.clear
      }
    }
    .padding(-bleed)
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  @MainActor private static func image(_ shape: Shape, bleed: CGFloat) -> CGImage? {
    let theme = ThemeStore.shared.theme
    var images = drawn?.theme == theme ? drawn?.images ?? [:] : [:]

    if let image = images[shape] { return image }

    let renderer = ImageRenderer(
      content: MascotMark(halo: shape.glows ? 1 : 0).frame(width: shape.size, height: shape.size).padding(bleed))

    renderer.scale = shape.scale

    guard let image = renderer.cgImage else { return nil }

    images[shape] = image
    drawn = (theme, images)

    return image
  }
}

// oxlint-disable-next-line visor/comments -- design contract halos and Reduce Transparency
/// The mascot's accent glow, the one glow Visor draws, from the contract's two halos: fainter on light
/// themes, and none with Reduce Transparency. `halo` strengthens it.
private struct MascotGlow: ViewModifier {
  let glow: Color
  let halo: Double
  @Environment(\.accessibilityReduceTransparency) private var plain
  @State private var size: CGFloat = 32

  func body(content: Content) -> some View {
    let light = ThemeStore.shared.theme.light

    content
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        size = $0
      }
      .shadow(color: shade(MascotGlowRules.wide, light: light), radius: size * MascotGlowRules.wide.reach * halo)
      .shadow(color: shade(MascotGlowRules.tight, light: light), radius: size * MascotGlowRules.tight.reach * halo)
  }

  private func shade(_ ring: MascotGlowRules.Halo, light: Bool) -> Color {
    plain ? .clear : glow.opacity(min(1, (light ? ring.light : ring.dark) / 100 * halo))
  }
}

extension MascotLayer {
  struct Cell: Hashable {
    let x: Int
    let y: Int
  }

  private var cells: [Cell] {
    runs.filter { $0.count == 3 }.flatMap { run in (0..<run[2]).map { Cell(x: run[0] + $0, y: run[1]) } }
  }

  private static func layer(_ tone: String) -> MascotLayer? { all.first { $0.tone == tone } }
  private static func ink(_ tone: String) -> Color { layer(tone)?.color.flatMap { Color(hexString: $0) } ?? .gray }

  static let body = ["hollow", "shell", "rim"].compactMap { layer($0) }.map { layer in
    (cells: layer.cells, ink: layer.color.flatMap { Color(hexString: $0) })
  }
  static let pupil = layer("glow")?.cells ?? []
  static let glint = layer("glint")?.cells ?? []
  static let lens = layer("void")?.cells ?? []
  static let lensSet = Set(lens)
  static let lensTop = lens.map(\.y).min() ?? 0
  static let lensRows = (lens.map(\.y).max() ?? 0) - lensTop + 1
  static let hollow = ink("hollow")
  static let shell = ink("shell")
  static let void = ink("void")
}

#Preview {
  MascotMark(look: CGPoint(x: 3, y: 2)).frame(width: 160).padding().background(Palette.bg)
}
