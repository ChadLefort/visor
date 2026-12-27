import CoreGraphics

public struct TerminalPreview: Equatable, Sendable {
  public let columns: Int
  public let rows: Range<Int>
  public let scale: CGFloat
  public let top: CGFloat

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
