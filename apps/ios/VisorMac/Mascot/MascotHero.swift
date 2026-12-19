import SwiftUI
import VisorKit

struct MascotHero: View {
  let eye: MascotEye
  var perked = false
  var covered = false
  var size = Self.boardSize
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.accessibilityReduceTransparency) private var plain
  @Environment(\.windowVisibility) private var window

  var body: some View {
    let floating = !still && !covered && window.visible

    Color.clear
      .overlay(alignment: .top) { halo(floating) }
      .overlay(alignment: .top) { HeroMark(eye: eye, perked: perked, size: size, floating: floating) }
      .frame(width: size, height: Self.height(size))
      .id(still)
      .accessibilityHidden(true)
  }

  static let boardSize: CGFloat = 196

  static func height(_ size: CGFloat) -> CGFloat { size * (18 + boardSize + 10) / boardSize }

  private func board(_ points: CGFloat) -> CGFloat { points * size / Self.boardSize }

  @ViewBuilder
  private func halo(_ floating: Bool) -> some View {
    if !plain {
      let across = board(300)
      let swell = 0.08
      let breath = Sway.breath {
        LayerMotion.Look(scale: CGSize(width: 1 + $0 * swell, height: 1 + $0 * swell), opacity: 0.55 + $0 * 0.35)
      }

      Color.clear
        .frame(width: across, height: across)
        .contentShape(.circle)
        .overlay {
          Circle()
            .fill(
              RadialGradient(
                stops: [
                  .init(color: Palette.accent.opacity(0.16), location: 0),
                  .init(color: Palette.accent.opacity(0.04), location: 0.45),
                  .init(color: .clear, location: 0.7),
                ], center: .center, startRadius: 0, endRadius: across / 2 * CGFloat(2).squareRoot())
            )
            .frame(width: across, height: across)
            .layerMotion(
              breath, playing: floating, room: CGSize(width: across * (1 + swell), height: across * (1 + swell)))
        }
        .offset(y: board(-30))
    }
  }
}

private enum Sway {
  static let highest: CGFloat = 0.05

  static func breath(_ look: (CGFloat) -> LayerMotion.Look) -> LayerMotion {
    LayerMotion(period: 3.6, looks: turn(36).map { look(0.5 + 0.5 * sin($0)) })
  }

  static func lift(looks: Int, stepped: Bool = false, _ look: (CGFloat) -> LayerMotion.Look) -> LayerMotion {
    LayerMotion(period: 5, looks: turn(looks).map { look(0.5 - 0.5 * cos($0)) }, stepped: stepped)
  }

  private static func turn(_ looks: Int) -> [CGFloat] { (0..<looks).map { 2 * .pi * CGFloat($0) / CGFloat(looks) } }
}

private struct HeroMark: View {
  let eye: MascotEye
  let perked: Bool
  let size: CGFloat
  let floating: Bool
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.displayScale) private var scale
  @State private var lid = 0
  @State private var dilated = false
  @State private var hopped = false

  var body: some View {
    let rest = size * 18 / MascotHero.boardSize
    // oxlint-disable-next-line visor/comments -- a frame lasts 7 ms at 144 Hz
    // Enough looks that each whole pixel of the float lands within a frame of its time.
    let float = Sway.lift(looks: 600, stepped: true) {
      LayerMotion.Look(rise: whole(rest) - whole(rest - $0 * Sway.highest * size))
    }
    // oxlint-disable-next-line visor/comments -- MascotMark's glow spills past its frame
    // Room for the glow, and for the float above it.
    let room = crisp + (crisp * 0.3).rounded(.up) * 2

    Color.clear
      .frame(width: crisp, height: crisp)
      .contentShape(.rect)
      .overlay {
        MascotMark(look: eye.look, lid: lid)
          .overlay { if dilated { WidePupil(look: eye.look, lid: lid) } }
          .frame(width: crisp, height: crisp)
          .layerMotion(float, playing: floating, room: CGSize(width: room, height: room))
      }
      .offset(y: whole(rest) - (hopped ? whole(crisp / 32) : 0))
      .task(id: floating) { await live() }
      .onChange(of: perked) { _, perked in
        if perked { Task { await perkUp() } }
      }
  }

  private var crisp: CGFloat {
    let cell = max(1, (size * scale / 64).rounded(.down))

    return cell * 64 / scale
  }

  private func whole(_ points: CGFloat) -> CGFloat { (points * scale).rounded() / scale }

  // MARK: Blinks, glances and dilation

  private func live() async {
    defer {
      lid = 0
      dilated = false
    }

    guard floating else { return }

    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(Int.random(in: 2400...5200)))

      guard !Task.isCancelled else { return }

      switch Int.random(in: 0..<10) {
      case 0..<5: await blink()
      case 5..<8: await glance()
      default: await dilate(for: .milliseconds(700))
      }
    }
  }

  private func blink() async {
    let rows = MascotLayer.lensRows

    for row in stride(from: 2, through: rows, by: 2) {
      lid = row
      try? await Task.sleep(for: .milliseconds(12))
    }

    lid = rows
    try? await Task.sleep(for: .milliseconds(50))

    for row in stride(from: rows - 2, through: 0, by: -2) {
      lid = row
      try? await Task.sleep(for: .milliseconds(14))
    }

    lid = 0
  }

  private func glance() async {
    guard eye.look == .zero else { return }

    eye.look(CGFloat(Int.random(in: -MascotLook.reach...MascotLook.reach)), CGFloat(Int.random(in: -2...1)))
    try? await Task.sleep(for: .milliseconds(Int.random(in: 900...1600)))
    eye.look(0, 0)
  }

  private func dilate(for duration: Duration) async {
    dilated = true
    try? await Task.sleep(for: duration)
    dilated = false
  }

  private func perkUp() async {
    guard !still else { return }

    withAnimation(.spring(response: 0.28, dampingFraction: 0.45)) { hopped = true }
    eye.look(0, -2)
    dilated = true
    try? await Task.sleep(for: .milliseconds(420))
    withAnimation(.spring(response: 0.4, dampingFraction: 0.7)) { hopped = false }
    try? await Task.sleep(for: .milliseconds(800))
    dilated = false
    eye.look(0, 0)
  }
}

private struct WidePupil: View {
  let look: CGPoint
  let lid: Int

  var body: some View {
    Canvas(rendersAsynchronously: false) { context, size in
      let pixel = min(size.width, size.height) / 64
      let origin = CGPoint(x: (size.width - pixel * 64) / 2, y: (size.height - pixel * 64) / 2)
      let glint = Set(MascotLayer.glint.flatMap { $0.cells })
      let pupil = MascotLayer.pupil.filter { $0.glows }.flatMap { $0.cells }
        .map { MascotLayer.Cell(x: $0.x + Int(look.x), y: $0.y + Int(look.y)) }
      var path = Path()

      for cell in Set(pupil.flatMap(Self.around))
      where MascotLayer.lensSet.contains(cell) && !glint.contains(cell) && cell.y >= MascotLayer.lensTop + lid {
        path.addRect(
          CGRect(
            x: origin.x + CGFloat(cell.x) * pixel, y: origin.y + CGFloat(cell.y) * pixel, width: pixel, height: pixel))
      }

      context.fill(path, with: .color(Palette.accent))
    }
  }

  private static func around(_ cell: MascotLayer.Cell) -> [MascotLayer.Cell] {
    [
      MascotLayer.Cell(x: cell.x - 1, y: cell.y), MascotLayer.Cell(x: cell.x + 1, y: cell.y),
      MascotLayer.Cell(x: cell.x, y: cell.y - 1), MascotLayer.Cell(x: cell.x, y: cell.y + 1),
    ]
  }
}
