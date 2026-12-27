import SwiftUI
import VisorKit

nonisolated struct DotPatch: Hashable, Sendable {
  static let dot: CGFloat = 3

  let size: CGSize
  let inks: DitherInks

  @concurrent func image() async -> CGImage? {
    let columns = Int((size.width / Self.dot).rounded(.up))
    let rows = Int((size.height / Self.dot).rounded(.up))

    guard columns > 0, rows > 0 else { return nil }

    var dots = [UInt32](repeating: 0, count: columns * rows)

    for y in 0..<rows {
      for x in 0..<columns { dots[y * columns + x] = dot(x, y) }
    }

    return Task.isCancelled ? nil : Dither.image(dots, width: columns, height: rows)
  }

  private func dot(_ x: Int, _ y: Int) -> UInt32 {
    LooseDot(x, y).map { DitherInks.dot($0.ink == .dim ? inks.dim : inks.accent, strength: $0.strength) } ?? 0
  }
}

struct LooseDots: View {
  var onDraw: (CGImage) -> Void = { _ in }

  var body: some View {
    GeometryReader { room in DitherDots(size: room.size, onDraw: onDraw) }.ignoresSafeArea()
  }
}

private struct DitherDots: View {
  let size: CGSize
  let onDraw: (CGImage) -> Void
  @Environment(\.ditherTheme) private var theme
  @State private var drawn: CGImage?

  var body: some View {
    let patch = DotPatch(size: size, inks: DitherInks(theme ?? ThemeStore.shared.theme))

    Color.clear
      .frame(width: size.width, height: size.height)
      .overlay(alignment: .topLeading) {
        if let drawn {
          Image(decorative: drawn, scale: 1)
            .resizable()
            .interpolation(.none)
            .frame(width: CGFloat(drawn.width) * DotPatch.dot, height: CGFloat(drawn.height) * DotPatch.dot)
        }
      }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .task(id: patch) {
        guard let image = await patch.image(), !Task.isCancelled else { return }

        drawn = image
        onDraw(image)
      }
  }
}
