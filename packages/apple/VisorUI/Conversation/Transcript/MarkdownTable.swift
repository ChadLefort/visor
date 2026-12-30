import SwiftUI
import Synchronization
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

struct MarkdownTable: View {
  let rows: [[String]]
  var columns: [MarkdownColumn] = []
  @Environment(\.dynamicTypeSize) private var typeSize

  // oxlint-disable-next-line visor/comments -- ViewThatFits proposes nothing to measure a choice's ideal width
  /// The table fits its columns to the width when their narrowest widths fit it; ViewThatFits asks the first choice's
  /// ideal width, which is that narrowest width, so a wider table falls to the second, which scrolls sideways.
  var body: some View {
    let cells = TableCells.of(rows, columns: columns, style: MarkdownStyle.current(size: typeSize))

    ViewThatFits(in: .horizontal) {
      DrawnTable(cells: cells, scrolls: false).tableEdges()
      ScrollView(.horizontal, showsIndicators: false) { DrawnTable(cells: cells, scrolls: true).tableEdges() }
        .scrollEdgeFades(.horizontal)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(rows.map { $0.joined(separator: ", ") }.joined(separator: "; "))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI calls a Layout's methods outside the main actor's isolation
/// A table's cells as attributed text, with each column's one-line width, measured once for a look. A Layout reads
/// it, which Swift treats as outside the main actor.
nonisolated final class TableCells: @unchecked Sendable {
  let texts: [[NSAttributedString]]
  let natural: [CGFloat]
  let edge: ProseColor
  let band: ProseColor
  private let heights = Mutex<[[CGFloat]: [CGFloat]]>([:])

  #if os(macOS)
    static let pad = CGSize(width: 14, height: 10)
    private static let widest: CGFloat = 320
    private static let narrowest: CGFloat = 120
    private static let options: NSString.DrawingOptions = [.usesLineFragmentOrigin, .usesFontLeading]
  #else
    static let pad = CGSize(width: 10, height: 8)
    private static let widest: CGFloat = 240
    private static let narrowest: CGFloat = 96
    private static let options: NSStringDrawingOptions = [.usesLineFragmentOrigin, .usesFontLeading]
  #endif
  private static let unbounded = CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)

  private nonisolated(unsafe) static let cache: NSCache<NSString, TableCells> = {
    let cache = NSCache<NSString, TableCells>()

    cache.countLimit = 200

    return cache
  }()

  @MainActor
  static func of(_ rows: [[String]], columns: [MarkdownColumn] = [], style: MarkdownStyle) -> TableCells {
    let key =
      "\(style.theme)|\(style.size)|\(columns)|"
      + rows.map { $0.joined(separator: "\u{1F}") }.joined(separator: "\u{1E}")

    if let cells = cache.object(forKey: key as NSString) { return cells }

    let cells = TableCells(rows, columns: columns, style: style, size: ProseLook.em(.subheadline))

    cache.setObject(cells, forKey: key as NSString)

    return cells
  }

  private init(_ rows: [[String]], columns aligned: [MarkdownColumn], style: MarkdownStyle, size: CGFloat) {
    let columns = rows.map(\.count).max() ?? 0
    let fonts = [PlatformFont.systemFont(ofSize: size, weight: .semibold), PlatformFont.systemFont(ofSize: size)]

    let texts = rows.enumerated().map { index, row in
      (0..<columns).map { column in
        MarkdownProse.words(
          column < row.count ? row[column] : "", font: fonts[min(index, 1)],
          color: index == 0 ? style.headingColor : style.textColor,
          paragraph: .default, commits: [:], style: style)
      }
    }
    self.texts = texts
    natural = (0..<columns).map { column in
      let widest = texts.map { Self.measured($0[column], in: Self.unbounded).width }.max() ?? 0

      return min((widest + 2 * Self.pad.width).rounded(.up), Self.widest)
    }
    edge = style.headingColor.withAlphaComponent(0.1)
    band = style.headingColor.withAlphaComponent(0.05)

    #if os(macOS)
      // oxlint-disable-next-line visor/comments -- AppKit measures an aligned line across the whole width offered
      // Aligned once the natural widths are known: an aligned line measures as wide as the room it's given.
      for (column, side) in aligned.prefix(columns).enumerated() where side != .leading {
        let paragraph = NSMutableParagraphStyle()

        paragraph.alignment = side == .center ? .center : .right

        for row in texts {
          row[column].addAttribute(
            .paragraphStyle, value: paragraph, range: NSRange(location: 0, length: row[column].length))
        }
      }
    #endif
  }

  var least: CGFloat { natural.reduce(0) { $0 + min($1, Self.narrowest) } }

  func widths(_ fill: CGFloat?) -> [CGFloat] {
    let total = natural.reduce(0, +)

    guard let fill, total > 0 else { return natural }

    if fill >= total { return Self.filling(natural.map { $0 + $0 / total * (fill - total) }, fill) }

    let spare = natural.reduce(0) { $0 + max(0, $1 - Self.narrowest) }

    guard spare > 0 else { return natural }

    let taken = min(total - fill, spare) / spare

    return Self.filling(natural.map { $0 - max(0, $0 - Self.narrowest) * taken }, fill)
  }

  private static func filling(_ widths: [CGFloat], _ fill: CGFloat) -> [CGFloat] {
    var rounded = widths.map { $0.rounded(.down) }
    let rest = fill.rounded(.down) - rounded.reduce(0, +)

    rounded[rounded.count - 1] += min(max(0, rest), CGFloat(rounded.count))

    return rounded
  }

  func rowHeights(_ widths: [CGFloat]) -> [CGFloat] {
    if let known = heights.withLock({ $0[widths] }) { return known }

    let found = texts.map { row -> CGFloat in
      zip(row, widths).map { text, width -> CGFloat in
        let room = CGSize(width: max(1, width - 2 * Self.pad.width), height: .greatestFiniteMagnitude)

        return (Self.measured(text, in: room).height + 2 * Self.pad.height).rounded(.up)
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
    let (storage, layout, container) = Self.laid(text, width: widths[column] - 2 * Self.pad.width)

    defer { withExtendedLifetime(storage) {} }

    let inside = CGPoint(
      x: point.x - widths[..<column].reduce(0, +) - Self.pad.width,
      y: point.y - heights[..<row].reduce(0, +) - Self.pad.height)
    let glyph = layout.glyphIndex(for: inside, in: container)

    guard layout.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).contains(inside)
    else { return nil }

    let index = layout.characterIndexForGlyph(at: glyph)

    return index < text.length ? text.attribute(.link, at: index, effectiveRange: nil) as? URL : nil
  }

  private static func laid(
    _ text: NSAttributedString, width: CGFloat
  ) -> (NSTextStorage, MarkdownLayoutManager, NSTextContainer) {
    let storage = NSTextStorage(attributedString: text)
    let layout = MarkdownLayoutManager()
    let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))

    container.lineFragmentPadding = 0
    layout.addTextContainer(container)
    storage.addLayoutManager(layout)

    return (storage, layout, container)
  }

  private static func hasChips(_ text: NSAttributedString) -> Bool {
    var found = false

    text.enumerateAttribute(.backgroundColor, in: NSRange(location: 0, length: text.length)) { color, _, stop in
      guard color != nil else { return }

      found = true
      stop.pointee = true
    }

    return found
  }

  private static func measured(_ text: NSAttributedString, in size: CGSize) -> CGRect {
    #if os(macOS)
      text.boundingRect(with: size, options: options)
    #else
      text.boundingRect(with: size, options: options, context: nil)
    #endif
  }

  private static func slot(_ offset: CGFloat, _ sizes: [CGFloat]) -> Int? {
    var end: CGFloat = 0

    return sizes.firstIndex { size in
      end += size

      return offset < end
    }
  }

  func draw(in cgContext: CGContext, bounds: CGRect, widths: [CGFloat], heights: [CGFloat]) {
    var top: CGFloat = 0

    for (row, height) in heights.enumerated() {
      defer { top += height }

      if row == 0 {
        cgContext.setFillColor(band.cgColor)
        cgContext.fill(CGRect(x: 0, y: 0, width: bounds.width, height: height))
      } else {
        cgContext.setFillColor(edge.cgColor)
        cgContext.fill(CGRect(x: 0, y: top, width: bounds.width, height: 1))
      }

      var left: CGFloat = 0

      for (column, width) in widths.enumerated() {
        if column > 0 {
          cgContext.setFillColor(edge.cgColor)
          cgContext.fill(CGRect(x: left, y: top, width: 1, height: height))
        }

        let room = CGRect(
          x: left + Self.pad.width, y: top + Self.pad.height, width: width - 2 * Self.pad.width,
          height: height - 2 * Self.pad.height)

        #if os(macOS)
          let text = texts[row][column]

          // oxlint-disable-next-line visor/comments -- NSAttributedString draws a background as a bare square
          // A string drawn by itself has square backgrounds, so a cell with code goes through the layout that rounds them.
          if Self.hasChips(text) {
            let (storage, layout, container) = Self.laid(text, width: room.width)
            let glyphs = layout.glyphRange(for: container)

            layout.drawBackground(forGlyphRange: glyphs, at: room.origin)
            layout.drawGlyphs(forGlyphRange: glyphs, at: room.origin)
            withExtendedLifetime(storage) {}
          } else {
            text.draw(with: room, options: Self.options)
          }
        #else
          texts[row][column].draw(with: room, options: Self.options, context: nil)
        #endif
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
        let heights = cells.rowHeights(widths)

        context.withCGContext { drawing in
          #if canImport(UIKit)
            UIGraphicsPushContext(drawing)
            defer { UIGraphicsPopContext() }
          #else
            NSGraphicsContext.saveGraphicsState()
            defer { NSGraphicsContext.restoreGraphicsState() }
            NSGraphicsContext.current = NSGraphicsContext(cgContext: drawing, flipped: true)
          #endif
          cells.draw(in: drawing, bounds: CGRect(origin: .zero, size: size), widths: widths, heights: heights)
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
