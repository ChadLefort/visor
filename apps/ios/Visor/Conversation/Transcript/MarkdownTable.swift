import SwiftUI
import Synchronization
import VisorKit

struct MarkdownTable: View {
  let rows: [[String]]
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    #if os(macOS)
      lined
    #else
      plain
    #endif
  }

  #if os(macOS)
    // oxlint-disable-next-line visor/comments -- ViewThatFits proposes nothing to measure a choice's ideal width
    /// The table fits its columns to the width when their narrowest widths fit it; ViewThatFits asks the first choice's
    /// ideal width, which is that narrowest width, so a wider table falls to the second, which scrolls sideways.
    private var lined: some View {
      let cells = TableCells.of(rows, style: MarkdownStyle.current(size: typeSize))

      return ViewThatFits(in: .horizontal) {
        DrawnTable(cells: cells, scrolls: false).tableEdges()
        ScrollView(.horizontal, showsIndicators: false) { DrawnTable(cells: cells, scrolls: true).tableEdges() }
          .horizontalTranscriptFade()
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(rows.map { $0.joined(separator: ", ") }.joined(separator: "; "))
    }
  #else
    private var plain: some View {
      ScrollView(.horizontal, showsIndicators: false) {
        Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
          ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
            GridRow {
              ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                Text(MarkdownText.inline(cell))
                  .font(index == 0 ? ProseLook.table.weight(.semibold) : ProseLook.table)
                  .foregroundStyle(index == 0 ? Palette.text : Palette.muted)
                  .fixedSize()
              }
            }

            if index == 0 { Divider().overlay(Palette.border) }
          }
        }
        .padding(12)
      }
      .horizontalTranscriptFade()
      .background(Palette.panelDark, in: .rect(cornerRadius: 10))
    }
  #endif
}

#if os(macOS)
  // oxlint-disable-next-line visor/comments -- SwiftUI calls a Layout's methods outside the main actor's isolation
  /// A table's cells as attributed text, with each column's one-line width, measured once for a look. A Layout reads
  /// it, which Swift treats as outside the main actor.
  nonisolated final class TableCells: @unchecked Sendable {
    let texts: [[NSAttributedString]]
    let natural: [CGFloat]
    let edge: NSColor
    let band: NSColor
    private let heights = Mutex<[[CGFloat]: [CGFloat]]>([:])

    static let pad = CGSize(width: 14, height: 10)
    private static let widest: CGFloat = 320
    private static let narrowest: CGFloat = 120
    private static let options: NSString.DrawingOptions = [.usesLineFragmentOrigin, .usesFontLeading]
    private static let unbounded = CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)

    private nonisolated(unsafe) static let cache: NSCache<NSString, TableCells> = {
      let cache = NSCache<NSString, TableCells>()

      cache.countLimit = 200

      return cache
    }()

    @MainActor
    static func of(_ rows: [[String]], style: MarkdownStyle) -> TableCells {
      let key =
        "\(style.theme)|\(style.size)|" + rows.map { $0.joined(separator: "\u{1F}") }.joined(separator: "\u{1E}")

      if let cells = cache.object(forKey: key as NSString) { return cells }

      let cells = TableCells(rows, style: style, size: ProseLook.em(.subheadline))

      cache.setObject(cells, forKey: key as NSString)

      return cells
    }

    private init(_ rows: [[String]], style: MarkdownStyle, size: CGFloat) {
      let columns = rows.map(\.count).max() ?? 0
      let fonts = [NSFont.systemFont(ofSize: size, weight: .semibold), NSFont.systemFont(ofSize: size)]

      let texts = rows.enumerated().map { index, row in
        (0..<columns).map { column in
          MarkdownProse.words(
            column < row.count ? row[column] : "", font: fonts[min(index, 1)], color: style.textColor,
            paragraph: .default, commits: [:], style: style)
        }
      }
      self.texts = texts
      natural = (0..<columns).map { column in
        let widest = texts.map { $0[column].boundingRect(with: Self.unbounded, options: Self.options).width }.max() ?? 0

        return min((widest + 2 * Self.pad.width).rounded(.up), Self.widest)
      }
      edge = style.textColor.withAlphaComponent(0.1)
      band = style.textColor.withAlphaComponent(0.05)
    }

    var least: CGFloat { natural.reduce(0) { $0 + min($1, Self.narrowest) } }

    func widths(_ fill: CGFloat?) -> [CGFloat] {
      let total = natural.reduce(0, +)

      guard let fill, total > 0 else { return natural }

      if fill >= total { return natural.map { ($0 + $0 / total * (fill - total)).rounded(.down) } }

      let spare = natural.reduce(0) { $0 + max(0, $1 - Self.narrowest) }

      guard spare > 0 else { return natural }

      let taken = min(total - fill, spare) / spare

      return natural.map { ($0 - max(0, $0 - Self.narrowest) * taken).rounded(.down) }
    }

    func rowHeights(_ widths: [CGFloat]) -> [CGFloat] {
      if let known = heights.withLock({ $0[widths] }) { return known }

      let found = texts.map { row -> CGFloat in
        zip(row, widths).map { text, width -> CGFloat in
          let room = CGSize(width: max(1, width - 2 * Self.pad.width), height: .greatestFiniteMagnitude)

          return (text.boundingRect(with: room, options: Self.options).height + 2 * Self.pad.height).rounded(.up)
        }
        .max() ?? 0
      }

      heights.withLock { $0[widths] = found }

      return found
    }

    func link(at point: CGPoint, width: CGFloat) -> URL? {
      let widths = widths(width)
      let heights = rowHeights(widths)

      guard let row = Self.slot(point.y, heights), let column = Self.slot(point.x, widths) else { return nil }

      let text = texts[row][column]
      let storage = NSTextStorage(attributedString: text)
      let layout = NSLayoutManager()
      let container = NSTextContainer(
        size: CGSize(width: widths[column] - 2 * Self.pad.width, height: .greatestFiniteMagnitude))

      container.lineFragmentPadding = 0
      layout.addTextContainer(container)
      storage.addLayoutManager(layout)

      let inside = CGPoint(
        x: point.x - widths[..<column].reduce(0, +) - Self.pad.width,
        y: point.y - heights[..<row].reduce(0, +) - Self.pad.height)
      let glyph = layout.glyphIndex(for: inside, in: container)

      guard layout.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).contains(inside)
      else { return nil }

      let index = layout.characterIndexForGlyph(at: glyph)

      return index < text.length ? text.attribute(.link, at: index, effectiveRange: nil) as? URL : nil
    }

    private static func slot(_ offset: CGFloat, _ sizes: [CGFloat]) -> Int? {
      var end: CGFloat = 0

      return sizes.firstIndex { size in
        end += size

        return offset < end
      }
    }

    func draw(in bounds: CGRect, widths: [CGFloat], heights: [CGFloat]) {
      var top: CGFloat = 0

      for (row, height) in heights.enumerated() {
        defer { top += height }

        if row == 0 {
          band.setFill()
          CGRect(x: 0, y: 0, width: bounds.width, height: height).fill()
        } else {
          edge.setFill()
          CGRect(x: 0, y: top, width: bounds.width, height: 1).fill(using: .sourceOver)
        }

        var left: CGFloat = 0

        for (column, width) in widths.enumerated() {
          if column > 0 {
            edge.setFill()
            CGRect(x: left, y: top, width: 1, height: height).fill(using: .sourceOver)
          }

          let room = CGRect(
            x: left + Self.pad.width, y: top + Self.pad.height, width: width - 2 * Self.pad.width,
            height: height - 2 * Self.pad.height)

          texts[row][column].draw(with: room, options: Self.options)
          left += width
        }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit walks a moving page's NSViews each frame for the drag region
  /// A Canvas rather than an NSView, which AppKit would walk each frame of a scroll for the window's drag region.
  private struct DrawnTable: View {
    let cells: TableCells
    let scrolls: Bool
    @State private var width: CGFloat = 0
    @Environment(\.openURL) private var openURL

    var body: some View {
      TableFrame(cells: cells, scrolls: scrolls) {
        Canvas { context, size in
          let widths = cells.widths(size.width)

          context.withCGContext { drawing in
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(cgContext: drawing, flipped: true)
            cells.draw(in: CGRect(origin: .zero, size: size), widths: widths, heights: cells.rowHeights(widths))
            NSGraphicsContext.restoreGraphicsState()
          }
        }
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          width = $0
        }
        .onTapGesture { point in
          if let link = cells.link(at: point, width: width) { openURL(link) }
        }
      }
    }
  }

  private struct TableFrame: Layout {
    let cells: TableCells
    let scrolls: Bool

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
      let offered = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? cells.least
      let widths = cells.widths(scrolls ? nil : offered)

      return CGSize(width: widths.reduce(0, +), height: cells.rowHeights(widths).reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
      subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
  }

  extension View {
    fileprivate func tableEdges() -> some View {
      clipShape(.rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.text.opacity(0.1)) }
    }
  }
#endif
