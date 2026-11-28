import CoreGraphics

/// The part of a terminal a preview card shows: the terminal as this phone shows it, at the phone's
/// columns and scaled to the card's width, ending at the latest output. A pane wider than the phone
/// keeps its leftmost columns, where prompts and output start, rather than shrinking the whole grid.
public struct TerminalPreview: Equatable, Sendable {
  /// The leftmost columns shown.
  public let columns: Int
  /// The rows shown, top to bottom.
  public let rows: Range<Int>
  /// The card's size over the terminal's own, the same across and down.
  public let scale: CGFloat
  /// Where the first row starts, down the card: below zero when the top row is cut off to keep the
  /// last one whole on the card's bottom edge.
  public let top: CGFloat

  /// `cell` is the phone terminal's cell, `phoneColumns` the columns the phone's own terminal fits
  /// (nil before it has laid out, which shows every column), and `lastRow` the lowest row in use.
  public init?(card: CGSize, cell: CGSize, pane: (columns: Int, rows: Int), phoneColumns: Int?, lastRow: Int) {
    guard card.width > 0, card.height > 0, cell.width > 0, cell.height > 0, pane.columns > 0, pane.rows > 0
    else { return nil }

    columns = min(pane.columns, max(phoneColumns ?? pane.columns, 1))
    scale = card.width / (CGFloat(columns) * cell.width)

    let height = cell.height * scale
    let fits = Int((card.height / height).rounded(.up))
    let end = min(max(lastRow, 0) + 1, pane.rows)
    let start = max(end - fits, 0)

    rows = start..<min(start + fits, pane.rows)
    top = min(card.height - CGFloat(rows.count) * height, 0)
  }
}
