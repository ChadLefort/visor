import SwiftUI
import VisorKit

/// Visor's mark: the pixel steel sphere whose eye glows in the accent. The pupil looks `look` whole
/// mark pixels off centre and shows only through the lens, while the glint stays on the glass, as the
/// web's `sentinelGrid` draws it.
struct SentinelMark: View {
  var glow: Color = Palette.accent
  var look: CGPoint = .zero

  var body: some View {
    Canvas(rendersAsynchronously: false) { context, size in
      let pixel = min(size.width, size.height) / 64
      let origin = CGPoint(x: (size.width - pixel * 64) / 2, y: (size.height - pixel * 64) / 2)
      let dx = Int(look.x)
      let dy = Int(look.y)

      func fill(_ cells: [SentinelLayer.Cell], _ color: Color) {
        var path = Path()

        for cell in cells {
          path.addRect(
            CGRect(
              x: origin.x + CGFloat(cell.x) * pixel, y: origin.y + CGFloat(cell.y) * pixel, width: pixel, height: pixel)
          )
        }

        context.fill(path, with: .color(color))
      }

      for layer in SentinelLayer.body { fill(layer.cells, layer.steel) }

      fill(SentinelLayer.lens, SentinelLayer.void)

      for layer in SentinelLayer.pupil {
        let moved = layer.cells.map { SentinelLayer.Cell(x: $0.x + dx, y: $0.y + dy) }
          .filter { SentinelLayer.lensSet.contains($0) }

        fill(moved, layer.tone == "glow" ? glow : glow.mix(with: .black, by: 0.5))
      }

      for layer in SentinelLayer.glint { fill(layer.cells, layer.steel) }
    }
    .aspectRatio(1, contentMode: .fit)
    .modifier(SentinelGlow(glow: glow))
    .accessibilityHidden(true)
  }
}

/// Sentinel's accent glow, the one glow Visor draws, as the design system's `.sentinel-mark` does: two
/// halos reaching a share of the mark's size, fainter on light themes, and none with Reduce
/// Transparency.
private struct SentinelGlow: ViewModifier {
  let glow: Color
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
      .shadow(color: plain ? .clear : glow.opacity(light ? 0.10 : 0.18), radius: size * 0.086)
      .shadow(color: plain ? .clear : glow.opacity(light ? 0.08 : 0.12), radius: size * 0.023)
  }
}

extension SentinelLayer {
  struct Cell: Hashable {
    let x: Int
    let y: Int
  }

  var cells: [Cell] {
    runs.filter { $0.count == 3 }.flatMap { run in (0..<run[2]).map { Cell(x: run[0] + $0, y: run[1]) } }
  }

  var steel: Color { Color(hexString: color ?? "") ?? .gray }

  private static let lensTones: Set<String> = ["void", "glowdim", "glow"]

  /// The parts that move apart: the body with the eye's bezel, the dark lens, the pupil and the glint.
  static let body = all.filter { !lensTones.contains($0.tone) && $0.tone != "spec" }
  static let pupil = all.filter { $0.tone == "glow" || $0.tone == "glowdim" }
  static let glint = all.filter { $0.tone == "spec" }
  static let lens = all.filter { lensTones.contains($0.tone) }.flatMap(\.cells)
  static let lensSet = Set(lens)
  static let void = all.first { $0.tone == "void" }?.steel ?? .black
}

/// Where Sentinel's pupil looks, a whole mark pixel at a time, as the web's `sentinel-eye` moves it:
/// along typed text, after the owner's typing, and around while it listens and talks.
@Observable
final class SentinelEye {
  private(set) var look: CGPoint = .zero
  @ObservationIgnored private var target: CGPoint = .zero
  @ObservationIgnored private var walker: Task<Void, Never>?
  @ObservationIgnored private var idle: Task<Void, Never>?

  /// How far the pupil looks, in mark pixels, keeping it inside the lens.
  static let reach: CGFloat = 3
  private static let step = Duration.milliseconds(50)
  private static let idleAfter = Duration.seconds(1)

  var still: Bool { UIAccessibility.isReduceMotionEnabled }

  // A whole pixel toward the target, or none once there.
  private static func unit(_ gap: CGFloat) -> CGFloat { gap > 0 ? 1 : gap < 0 ? -1 : 0 }

  func look(_ x: CGFloat, _ y: CGFloat) {
    target = CGPoint(x: x.rounded(), y: y.rounded())

    if still {
      look = target

      return
    }

    guard walker == nil else { return }

    walker = Task { @MainActor [weak self] in
      while let self, self.look != self.target, !Task.isCancelled {
        self.look = CGPoint(
          x: self.look.x + Self.unit(self.target.x - self.look.x),
          y: self.look.y + Self.unit(self.target.y - self.look.y))
        try? await Task.sleep(for: Self.step)
      }

      self?.walker = nil
    }
  }

  /// Reads `letters` letters as they type out, 110 ms each: down at the line, left to right, then back up.
  func readAlong(_ letters: Int) async {
    guard !still, letters > 0 else { return }

    for letter in 0..<letters {
      look(-Self.reach + 2 * Self.reach * CGFloat(letter) / CGFloat(max(1, letters - 1)), Self.reach)
      try? await Task.sleep(for: .milliseconds(110))

      if Task.isCancelled { return }
    }

    try? await Task.sleep(for: Self.idleAfter)
    look(0, 0)
  }

  /// Follows the owner's typing to the end of the line they're on, then looks back up after a second.
  func follow(_ text: String, across perLine: Int = 34) {
    let line = text.split(separator: "\n", omittingEmptySubsequences: false).last ?? ""
    let along = CGFloat(line.count % perLine) / CGFloat(perLine)

    look(-Self.reach + 2 * Self.reach * along, Self.reach)
    idle?.cancel()
    idle = Task { @MainActor [weak self] in
      try? await Task.sleep(for: Self.idleAfter)

      if !Task.isCancelled { self?.look(0, 0) }
    }
  }

  /// Glances around while listening or talking, and scans side to side while thinking, until cancelled.
  func wander(scanning: Bool) async {
    var side: CGFloat = 1

    while !Task.isCancelled {
      if scanning {
        look(side * Self.reach, 0)
        side = -side
        try? await Task.sleep(for: .milliseconds(700))
      } else {
        look(CGFloat(Int.random(in: -3...3)), CGFloat(Int.random(in: -2...2)))
        try? await Task.sleep(for: .milliseconds(Int.random(in: 500...1300)))
      }
    }

    look(0, 0)
  }
}

#Preview {
  SentinelMark(look: CGPoint(x: 3, y: 2)).frame(width: 160).padding().background(Palette.bg)
}
