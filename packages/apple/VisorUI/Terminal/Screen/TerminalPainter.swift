import CoreGraphics
import Foundation
import TerminalCore
import VisorKit

#if canImport(UIKit)
  import UIKit

  private typealias FontDescriptor = UIFontDescriptor
  typealias TerminalTextColor = UIColor
#else
  import AppKit

  private typealias FontDescriptor = NSFontDescriptor
  typealias TerminalTextColor = NSColor
#endif

typealias GridPoint = (column: Int, row: Int)

struct TerminalFonts {
  let size: CGFloat
  let regular: PlatformFont
  let bold: PlatformFont
  let italic: PlatformFont
  let boldItalic: PlatformFont
  let cell: CGSize
  let lines = TerminalLines()

  init(size: CGFloat) {
    let face = Self.monoFace(size: size)
    let regular = face ?? .monospacedSystemFont(ofSize: size, weight: .regular)
    let bold =
      face.flatMap {
        Self.font(
          $0.fontDescriptor.addingAttributes([.traits: [FontDescriptor.TraitKey.weight: PlatformFont.Weight.bold]]),
          size: size)
      } ?? .monospacedSystemFont(ofSize: size, weight: .bold)

    self.size = size
    self.regular = regular
    self.bold = bold
    italic = Self.italic(of: regular, size: size)
    boldItalic = Self.italic(of: bold, size: size)
    cell = Self.cellSize(for: regular)
  }

  func face(bold: Bool, italic: Bool) -> PlatformFont {
    switch (bold, italic) {
    case (true, true): boldItalic
    case (true, false): self.bold
    case (false, true): self.italic
    case (false, false): regular
    }
  }

  private static func monoFace(size: CGFloat) -> PlatformFont? {
    Fonts.registerGlyphs()
    let glyphs = FontDescriptor(fontAttributes: [.family: Fonts.glyphs])

    return PlatformFont(name: Fonts.monoFace, size: size).flatMap {
      font($0.fontDescriptor.addingAttributes([.cascadeList: [glyphs]]), size: size)
    }
  }

  private static func font(_ descriptor: FontDescriptor, size: CGFloat) -> PlatformFont? {
    PlatformFont(descriptor: descriptor, size: size)
  }

  private static func cellSize(for font: PlatformFont) -> CGSize {
    let width = ("M" as NSString).size(withAttributes: [.font: font]).width

    return CGSize(width: ceil(width * 100) / 100, height: ceil(lineHeight(of: font)))
  }

  #if canImport(UIKit)
    private static func lineHeight(of font: UIFont) -> CGFloat { font.lineHeight }

    private static func italic(of face: UIFont, size: CGFloat) -> UIFont {
      let traits = face.fontDescriptor.symbolicTraits.union(.traitItalic)

      return face.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: size) } ?? face
    }
  #else
    private static func lineHeight(of font: NSFont) -> CGFloat { font.ascender - font.descender + font.leading }

    private static func italic(of face: NSFont, size: CGFloat) -> NSFont {
      let traits = face.fontDescriptor.symbolicTraits.union(.italic)

      return NSFont(descriptor: face.fontDescriptor.withSymbolicTraits(traits), size: size) ?? face
    }
  #endif
}

// oxlint-disable-next-line visor/comments -- CoreText looks for a fallback font each time it lays out a symbol the font lacks
/// Text already laid out in one size of font. Scrolling draws the same words again on other rows, and laying
/// out a symbol the font lacks, like the ─ of a rule, means finding a font that has it.
final class TerminalLines {
  private struct Key: Hashable {
    let text: String
    let font: PlatformFont
  }

  private static let limit = 4096
  private var lines: [Key: CTLine] = [:]

  func line(_ text: String, font: PlatformFont) -> CTLine {
    let key = Key(text: text, font: font)

    if let line = lines[key] { return line }

    if lines.count >= Self.limit { lines.removeAll(keepingCapacity: true) }

    let fromContext = NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String)
    let line = CTLineCreateWithAttributedString(
      NSAttributedString(string: text, attributes: [.font: font, fromContext: true]))

    lines[key] = line

    return line
  }
}

struct TerminalPainter {
  let fonts: TerminalFonts
  let selectionColor: TerminalColor?

  var cell: CGSize { fonts.cell }

  func span(of rect: CGRect, grid: (columns: Int, rows: Int)) -> (rows: Range<Int>, columns: Range<Int>) {
    let firstRow = min(max(Int(floor(rect.minY / cell.height)), 0), grid.rows)
    let lastRow = min(max(Int(ceil(rect.maxY / cell.height)), firstRow), grid.rows)
    let firstColumn = min(max(Int(floor(rect.minX / cell.width)) - 1, 0), grid.columns)
    let lastColumn = min(max(Int(ceil(rect.maxX / cell.width)), firstColumn), grid.columns)

    return (firstRow..<lastRow, firstColumn..<lastColumn)
  }

  func across(_ offset: CGFloat, columns: Int, width: CGFloat) -> CGFloat {
    min(max(offset, 0), max(CGFloat(columns) * cell.width - width, 0))
  }

  func gridPoint(_ point: CGPoint) -> GridPoint {
    (column: max(Int(point.x / cell.width), 0), row: max(Int(point.y / cell.height), 0))
  }

  func cursorBox(_ cursor: TerminalCursor) -> CGRect {
    CGRect(
      x: CGFloat(cursor.column) * cell.width, y: CGFloat(cursor.row) * cell.height, width: cell.width,
      height: cell.height)
  }

  func draw(_ frame: TerminalFrame, columns: Range<Int>, focused: Bool, in context: CGContext) {
    for (index, cells) in frame.rows.enumerated() {
      let y = CGFloat(frame.rowOffset + index) * cell.height

      drawBackgrounds(cells, columns: columns, y: y, frame: frame, in: context)
      drawText(cells, columns: columns, y: y, frame: frame, in: context)
    }

    if let cursor = frame.cursor { drawCursor(cursor, focused: focused, frame: frame, in: context) }
  }

  func drawPreview(
    _ frame: TerminalFrame, phoneColumns: Int?, focused: Bool, in size: CGSize, context: CGContext
  ) {
    guard
      let shown = TerminalPreview(
        card: size, cell: cell, pane: (frame.columns, frame.rows.count), phoneColumns: phoneColumns,
        lastRow: frame.lastUsedRow)
    else { return }

    context.translateBy(x: 0, y: shown.top)
    context.scaleBy(x: shown.scale, y: shown.scale)
    context.translateBy(x: 0, y: -CGFloat(shown.rows.lowerBound) * cell.height)

    for row in shown.rows {
      let cells = frame.rows[row]
      let columns = 0..<min(shown.columns, cells.count)
      let y = CGFloat(row) * cell.height

      drawBackgrounds(cells, columns: columns, y: y, frame: frame, in: context)
      drawText(cells, columns: columns, y: y, frame: frame, in: context)
    }

    if let cursor = frame.cursor { drawCursor(cursor, focused: focused, frame: frame, in: context) }
  }

  private func colors(
    of cell: TerminalCell, in frame: TerminalFrame
  ) -> (foreground: TerminalColor, background: TerminalColor?) {
    var foreground = cell.foreground ?? frame.foreground
    var background = cell.background

    if cell.inverse {
      (foreground, background) = (background ?? frame.background, foreground)
    }

    if cell.selected, let selectionColor { background = selectionColor }

    return (foreground, background)
  }

  private func drawBackgrounds(
    _ cells: [TerminalCell], columns: Range<Int>, y: CGFloat, frame: TerminalFrame, in context: CGContext
  ) {
    let lower = max(columns.lowerBound, 0)
    let upper = min(columns.upperBound, cells.count)

    guard lower < upper else { return }

    var column = lower

    while column < upper {
      let background = colors(of: cells[column], in: frame).background
      var end = column + 1

      while end < upper, colors(of: cells[end], in: frame).background == background { end += 1 }

      if let background {
        context.setFillColor(background.cgColor)
        context.fill(
          CGRect(
            x: CGFloat(column) * cell.width, y: y, width: CGFloat(end - column) * cell.width + 0.5,
            height: cell.height))
      }

      column = end
    }
  }

  // oxlint-disable-next-line visor/comments -- CoreText fallback fonts break the grid's column widths
  // Runs of plain ASCII cells in one style draw as one string; anything wider draws in its own
  // cell, so a wide character or a symbol from a fallback font can't push the grid out of line.
  private func drawText(
    _ cells: [TerminalCell], columns: Range<Int>, y: CGFloat, frame: TerminalFrame, in context: CGContext
  ) {
    var column = max(columns.lowerBound, 0)
    let upper = min(columns.upperBound, cells.count)

    while column < upper {
      let first = cells[column]

      let decorated = first.underline || first.strikethrough

      if first.text.isEmpty || first.invisible || (first.text == " " && !decorated) {
        column += 1

        continue
      }

      if let parts = BlockElement.parts(of: first.text) {
        context.fill(
          parts, in: CGRect(x: CGFloat(column) * cell.width, y: y, width: cell.width, height: cell.height),
          color: textColor(of: first, in: frame).cgColor)
        column += 1

        continue
      }

      var text = first.text
      var end = column + 1

      if first.text.allSatisfy(\.isASCII) {
        while end < upper, Self.sameRun(first, cells[end]) {
          text += cells[end].text.isEmpty ? " " : cells[end].text
          end += 1
        }
      }

      let start = CGPoint(x: CGFloat(column) * cell.width, y: y)

      if decorated {
        NSAttributedString(string: Self.asText(text), attributes: attributes(for: first, frame: frame)).draw(at: start)
      } else {
        draw(Self.asText(text), like: first, at: start, frame: frame, in: context)
      }

      column = end
    }
  }

  private func draw(
    _ text: String, like item: TerminalCell, at start: CGPoint, frame: TerminalFrame, in context: CGContext
  ) {
    context.setFillColor(textColor(of: item, in: frame).cgColor)
    // oxlint-disable-next-line visor/comments -- CoreText draws upward
    // The view's y runs down and CoreText's runs up.
    context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    context.textPosition = CGPoint(x: start.x, y: start.y + fonts.regular.ascender.rounded())
    CTLineDraw(fonts.lines.line(text, font: fonts.face(bold: item.bold, italic: item.italic)), context)
  }

  // oxlint-disable-next-line visor/comments -- Unicode emoji presentation, as desktop terminals draw it
  // A symbol that's text unless asked otherwise, like Claude Code's ⏺, draws as text, as a desktop
  // terminal shows it; an emoji like ✅, or one a program asked for in colour, keeps its colour.
  private static func asText(_ text: String) -> String {
    guard text.unicodeScalars.count == 1, let scalar = text.unicodeScalars.first, !scalar.isASCII,
      scalar.properties.isEmoji, !scalar.properties.isEmojiPresentation
    else { return text }

    return text + "\u{FE0E}"
  }

  private static func sameRun(_ first: TerminalCell, _ next: TerminalCell) -> Bool {
    (next.text.isEmpty || next.text.allSatisfy(\.isASCII)) && next.foreground == first.foreground
      && next.background == first.background && next.bold == first.bold && next.italic == first.italic
      && next.underline == first.underline && next.strikethrough == first.strikethrough
      && next.inverse == first.inverse && next.faint == first.faint && next.selected == first.selected
      && !next.invisible
  }

  private func textColor(of item: TerminalCell, in frame: TerminalFrame) -> TerminalTextColor {
    colors(of: item, in: frame).foreground.platformColor.withAlphaComponent(item.faint ? 0.6 : 1)
  }

  private func attributes(for item: TerminalCell, frame: TerminalFrame) -> [NSAttributedString.Key: Any] {
    var attributes: [NSAttributedString.Key: Any] = [
      .font: fonts.face(bold: item.bold, italic: item.italic), .foregroundColor: textColor(of: item, in: frame),
    ]

    if item.underline { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
    if item.strikethrough { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }

    return attributes
  }

  private func drawCursor(_ cursor: TerminalCursor, focused: Bool, frame: TerminalFrame, in context: CGContext) {
    let box = cursorBox(cursor)
    let color = (frame.cursorColor ?? frame.foreground).cgColor

    context.setFillColor(color)
    context.setStrokeColor(color)

    switch focused ? cursor.shape : .hollow {
    case .bar: context.fill(CGRect(x: box.minX, y: box.minY, width: 2, height: box.height))
    case .underline: context.fill(CGRect(x: box.minX, y: box.maxY - 2, width: box.width, height: 2))
    case .hollow: context.stroke(box.insetBy(dx: 0.5, dy: 0.5), width: 1)
    case .block:
      context.fill(box)

      let localRow = cursor.row - frame.rowOffset
      let row = frame.rows.indices.contains(localRow) ? frame.rows[localRow] : []

      if row.indices.contains(cursor.column), !row[cursor.column].text.isEmpty {
        NSAttributedString(
          string: row[cursor.column].text,
          attributes: [.font: fonts.regular, .foregroundColor: frame.background.platformColor]
        )
        .draw(at: box.origin)
      }
    }
  }

  static func word(around at: GridPoint, in frame: TerminalFrame) -> (start: GridPoint, end: GridPoint) {
    let row = frame.rows.indices.contains(at.row) ? frame.rows[at.row] : []
    let blank = { (column: Int) in
      !row.indices.contains(column) || row[column].text.trimmingCharacters(in: .whitespaces).isEmpty
    }

    guard !blank(at.column) else { return (at, at) }

    var (start, end) = (at.column, at.column)

    while start > 0, !blank(start - 1) { start -= 1 }
    while !blank(end + 1) { end += 1 }

    return ((start, at.row), (end, at.row))
  }
}

extension Terminal {
  // oxlint-disable-next-line visor/comments -- full-screen programs like Claude Code take the wheel themselves
  /// Scrolls by whole rows: a program on the whole screen, like Claude Code, scrolls itself, so it
  /// gets the bytes to send; otherwise the scrollback moves and nothing needs sending.
  func scrollOrWheel(rows: Int, at point: GridPoint) -> [UInt8] {
    let turns = wheel(rows: rows, column: point.column, row: point.row)

    if turns.isEmpty { scroll(by: rows) }

    return turns
  }
}

extension TerminalColor {
  #if canImport(UIKit)
    var platformColor: UIColor {
      UIColor(red: CGFloat(red) / 255, green: CGFloat(green) / 255, blue: CGFloat(blue) / 255, alpha: 1)
    }
  #else
    var platformColor: NSColor {
      NSColor(srgbRed: CGFloat(red) / 255, green: CGFloat(green) / 255, blue: CGFloat(blue) / 255, alpha: 1)
    }
  #endif

  var cgColor: CGColor { platformColor.cgColor }
}
