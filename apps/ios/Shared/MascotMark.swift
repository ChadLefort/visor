import SwiftUI
import VisorKit

/// Visor's mark: the pixel steel sphere whose eye glows in the accent. The pupil looks `look` whole
/// mark pixels off centre and shows only through the lens, while the glint stays on the glass, as the
/// web's `mascotGrid` draws it.
struct MascotMark: View {
  var glow: Color = Palette.accent
  var look: CGPoint = .zero
  var lit = true
  var halo: Double = 1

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

      for layer in MascotLayer.body { fill(layer.cells, layer.steel) }

      fill(MascotLayer.lens, MascotLayer.void)

      for layer in MascotLayer.pupil where lit {
        let moved = layer.cells.map { MascotLayer.Cell(x: $0.x + dx, y: $0.y + dy) }
          .filter { MascotLayer.lensSet.contains($0) }

        fill(moved, layer.glows ? glow : glow.mix(with: .black, by: 0.5))
      }

      for layer in MascotLayer.glint { fill(layer.cells, layer.steel) }
    }
    .aspectRatio(1, contentMode: .fit)
    .modifier(MascotGlow(glow: glow, halo: halo))
    .accessibilityHidden(true)
  }
}

struct StillMascot: View {
  let size: CGFloat
  @Environment(\.displayScale) private var scale
  @Environment(\.accessibilityReduceTransparency) private var plain

  @MainActor private static var drawn: (theme: VisorTheme, images: [Shape: UIImage])?

  private struct Shape: Hashable {
    let size: CGFloat
    let scale: CGFloat
    let plain: Bool
  }

  var body: some View {
    let bleed = (size * 0.25).rounded(.up)

    Image(uiImage: Self.image(size: size, bleed: bleed, scale: scale, plain: plain))
      .padding(-bleed)
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }

  @MainActor private static func image(size: CGFloat, bleed: CGFloat, scale: CGFloat, plain: Bool) -> UIImage {
    let theme = ThemeStore.shared.theme
    let shape = Shape(size: size, scale: scale, plain: plain)
    var images = drawn?.theme == theme ? drawn?.images ?? [:] : [:]

    if let image = images[shape] { return image }

    let renderer = ImageRenderer(
      content: MascotMark(halo: plain ? 0 : 1).frame(width: size, height: size).padding(bleed))

    renderer.scale = scale

    let image = renderer.uiImage ?? UIImage()

    images[shape] = image
    drawn = (theme, images)

    return image
  }
}

/// The mascot's accent glow, the one glow Visor draws, as the design system's `.mascot-mark` does: two
/// halos reaching a share of the mark's size, fainter on light themes, and none with Reduce
/// Transparency. `halo` strengthens it.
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
      .shadow(color: plain ? .clear : glow.opacity(min(1, (light ? 0.10 : 0.18) * halo)), radius: size * 0.086 * halo)
      .shadow(color: plain ? .clear : glow.opacity(min(1, (light ? 0.08 : 0.12) * halo)), radius: size * 0.023 * halo)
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

  private var steel: Color { Color(hexString: color ?? "") ?? .gray }

  private static let lensTones: Set<String> = ["void", "glowdim", "glow"]

  static let body = all.filter { !lensTones.contains($0.tone) && $0.tone != "spec" }.map {
    (cells: $0.cells, steel: $0.steel)
  }
  static let pupil = all.filter { $0.tone == "glow" || $0.tone == "glowdim" }.map {
    (cells: $0.cells, glows: $0.tone == "glow")
  }
  static let glint = all.filter { $0.tone == "spec" }.map { (cells: $0.cells, steel: $0.steel) }
  static let lens = all.filter { lensTones.contains($0.tone) }.flatMap(\.cells)
  static let lensSet = Set(lens)
  static let void = all.first { $0.tone == "void" }?.steel ?? .black
}

#Preview {
  MascotMark(look: CGPoint(x: 3, y: 2)).frame(width: 160).padding().background(Palette.bg)
}
