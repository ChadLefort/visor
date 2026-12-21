import SwiftUI

/// How much of a laid-out text draws as a reply types, and the cursor after it: lit, dark or none.
struct TextReveal: Equatable {
  let drawn: Int
  let cursor: Bool?
}

extension View {
  /// Lays the text out whole and shows `reveal.drawn` of its characters through a mask that only moves as
  /// typing goes on, so a frame of typing neither lays the text out nor measures the reply again. Its height
  /// ends at the line typing is on, so it grows a line at a time.
  @ViewBuilder
  func revealed(_ reveal: TextReveal?, em: CGFloat) -> some View {
    if let reveal { modifier(Revealed(reveal: reveal, em: em)) } else { self }
  }
}

private struct Revealed: ViewModifier {
  let reveal: TextReveal
  let em: CGFloat
  @State private var geometry = RevealGeometry(nil)

  func body(content: Content) -> some View {
    let spot = geometry.spot(reveal.drawn)

    content
      .fixedSize(horizontal: false, vertical: true)
      .onPreferenceChange(Text.LayoutKey.self) { layouts in
        let next = RevealGeometry(layouts.first?.layout)

        if next != geometry { geometry = next }
      }
      .mask(alignment: .topLeading) { mask(spot) }
      .overlay(alignment: .topLeading) { cursor(spot) }
      .frame(height: spot?.clip, alignment: .top)
      // oxlint-disable-next-line visor/comments -- an animation around the reply would ease the mask's offsets
      // Typing keeps its own pace, which an animation around the reply would otherwise ease.
      .transaction { $0.animation = nil }
  }

  // The lines above the one typing show whole, and that line shows up to the last drawn character. Moving
  // the line's band sideways is an offset, which SwiftUI draws without laying anything out.
  @ViewBuilder
  private func mask(_ spot: RevealGeometry.Spot?) -> some View {
    if let spot {
      ZStack(alignment: .topLeading) {
        Rectangle().frame(width: geometry.width, height: spot.top)
        Rectangle()
          .frame(width: geometry.width, height: spot.bottom - spot.top)
          .offset(x: spot.x - geometry.width, y: spot.top)
      }
    }
  }

  @ViewBuilder
  private func cursor(_ spot: RevealGeometry.Spot?) -> some View {
    if let spot, let lit = reveal.cursor {
      let size = Caret.size(em)

      Rectangle()
        .fill(lit ? Palette.accent : .clear)
        .frame(width: size.width, height: size.height)
        .offset(x: spot.x + Caret.gap(em), y: spot.baseline + em * 0.1 - size.height)
    }
  }
}

/// Where each line of a laid-out text sits and where each of its characters ends, read once per layout.
private struct RevealGeometry: Equatable {
  struct Line: Equatable {
    let start: Int
    let top: CGFloat
    let bottom: CGFloat
    let textBottom: CGFloat
    let baseline: CGFloat
    let left: CGFloat
    let edges: [Edge]
  }

  /// The characters before `end` have drawn by `x`.
  struct Edge: Equatable {
    let end: Int
    let x: CGFloat
  }

  /// The line typing is on: the band it shows in, how far along it typing is, and where the text's height
  /// stops, nil on its last line.
  struct Spot {
    let top: CGFloat
    let bottom: CGFloat
    let baseline: CGFloat
    let x: CGFloat
    let clip: CGFloat?
  }

  private(set) var lines: [Line] = []
  private(set) var width: CGFloat = 0

  init(_ layout: Text.Layout?) {
    guard let layout, let first = layout.first?.first?.characterIndices.first else { return }

    var top: CGFloat = 0

    for (index, line) in layout.enumerated() {
      let bounds = line.typographicBounds.rect
      let next = index + 1 < layout.count ? layout[index + 1].typographicBounds.rect.minY : bounds.maxY + bounds.height
      var edges: [Edge] = []
      var start = Int.max

      for run in line {
        for glyph in run.indices {
          let slice = run[glyph]
          let characters = slice.characterIndices.map { first.distance(to: $0) }

          guard let low = characters.min(), let high = characters.max() else { continue }

          start = min(start, low)
          edges.append(Edge(end: high + 1, x: slice.typographicBounds.rect.maxX))
        }
      }

      edges.sort { $0.end < $1.end }
      lines.append(
        Line(
          start: start, top: top, bottom: next, textBottom: bounds.maxY, baseline: line.typographicBounds.origin.y,
          left: bounds.minX, edges: edges))
      width = max(width, bounds.maxX)
      top = next
    }
  }

  func spot(_ drawn: Int) -> Spot? {
    guard let index = lines.lastIndex(where: { $0.start < max(drawn, 1) }) else { return nil }

    let line = lines[index]
    let x = line.edges.last(where: { $0.end <= drawn })?.x ?? line.left
    let last = index == lines.count - 1

    return Spot(
      top: line.top, bottom: line.bottom, baseline: line.baseline, x: x,
      clip: last ? nil : line.textBottom.rounded(.up))
  }
}
