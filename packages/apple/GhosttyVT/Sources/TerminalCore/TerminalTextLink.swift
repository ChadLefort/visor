import Foundation
import GhosttyVt

public struct TerminalTextLink: Hashable, Sendable {
  public struct Span: Hashable, Sendable {
    public let row: Int
    public let columns: Range<Int>
  }

  public let url: URL
  public let spans: [Span]

  public var text: String { url.isFileURL ? url.path(percentEncoded: false) : url.absoluteString }
}

extension TerminalFrame {
  public mutating func underline(_ link: TerminalTextLink) {
    for span in link.spans where rows.indices.contains(span.row - rowOffset) {
      for column in span.columns.clamped(to: rows[span.row - rowOffset].indices) {
        rows[span.row - rowOffset][column].underline = true
      }
    }
  }
}

extension Terminal {
  public func link(column: Int, row: Int, file: (String) -> URL?) -> TerminalTextLink? {
    guard let address = address(column: column, row: row) else {
      return writtenLink(Self.address, column: column, row: row, url: Self.web)
        ?? writtenLink(Self.path, column: column, row: row, url: file)
    }

    let linked = URL(string: address).flatMap { $0.isFileURL ? file($0.path(percentEncoded: false)) : nil }

    return (linked ?? Self.web(address)).map { TerminalTextLink(url: $0, spans: spans(of: address, around: row)) }
  }

  private static func web(_ address: String) -> URL? {
    guard let url = URL(string: address), ["http", "https"].contains(url.scheme?.lowercased()), url.user() == nil,
      url.password() == nil
    else { return nil }

    return url
  }

  private func address(column: Int, row: Int) -> String? {
    guard var cell = gridRef(column: column, row: row) else { return nil }

    var length = 0

    ghostty_grid_ref_hyperlink_uri(&cell, nil, 0, &length)

    guard length > 0 else { return nil }

    var bytes = [UInt8](repeating: 0, count: length)

    ghostty_grid_ref_hyperlink_uri(&cell, &bytes, bytes.count, &length)

    return String(decoding: bytes, as: UTF8.self)
  }

  // oxlint-disable-next-line visor/comments -- programs like Claude Code break long lines themselves and link each piece
  // A linked text can go on over several rows, each with the same address.
  private func spans(of address: String, around row: Int) -> [TerminalTextLink.Span] {
    let size = gridSize
    let linked = { (row: Int) in
      IndexSet((0..<size.columns).filter { self.address(column: $0, row: row) == address }).rangeView
        .map { TerminalTextLink.Span(row: row, columns: $0) }
    }
    let above = (0..<row).reversed().lazy.map(linked).prefix { !$0.isEmpty }
    let below = (row..<max(size.rows, row)).lazy.map(linked).prefix { !$0.isEmpty }

    return Array(above.reversed().joined()) + below.joined()
  }

  // oxlint-disable-next-line visor/comments -- Ghostty's own pattern for a web address
  // An address may hold parentheses, but not the punctuation or brackets around it.
  // One character at a time: a repeat inside a repeat takes twice as long for every dot after an address.
  private static let address = try? NSRegularExpression(
    pattern:
      #"https?://(?:\[[:0-9a-f]+\](?::[0-9]+)?|[\w\-.~:/?#@!$&*+,;=%]|(?<=[\w\-.~:/?#@!$&*+,;=%])[(\[]\w*[)\]])+(?<![,.:;!?])"#,
    options: .caseInsensitive)

  private static let path = try? NSRegularExpression(
    pattern: #"(?:[\w\-.~/@+$]|\\ |(?<=/)[(\[][\w.\-]+[)\]])+(?<!\.)(?::[0-9]+)*"#)

  private func writtenLink(
    _ pattern: NSRegularExpression?, column: Int, row: Int, url: (String) -> URL?
  ) -> TerminalTextLink? {
    guard let top = screenRow(of: 0) else { return nil }

    let (text, places) = line(around: top + row)
    let whole = NSRange(location: 0, length: places.count)

    for match in pattern?.matches(in: text, range: whole) ?? [] {
      let cells = Dictionary(grouping: places[match.range.lowerBound..<match.range.upperBound], by: \.row)
      let spans = cells.sorted { $0.key < $1.key }.compactMap { row, cells in
        cells.first.flatMap { first in
          cells.last.map { TerminalTextLink.Span(row: row - top, columns: first.column..<$0.column + 1) }
        }
      }

      guard spans.contains(where: { $0.row == row && $0.columns.contains(column) }) else { continue }

      return url((text as NSString).substring(with: match.range)).map { TerminalTextLink(url: $0, spans: spans) }
    }

    return nil
  }

  private func line(around row: Int) -> (text: String, places: [(row: Int, column: Int)]) {
    let size = gridSize
    var (first, last) = (row, row)

    while first > max(row - size.rows, 0), wraps(first - 1) { first -= 1 }
    while last < row + size.rows, wraps(last) { last += 1 }

    var text = ""
    var places: [(row: Int, column: Int)] = []

    for row in first...last {
      for column in 0..<size.columns {
        guard let written = written(column: column, row: row) else { continue }

        text += written
        places += repeatElement((row, column), count: written.utf16.count)
      }
    }

    return (text, places)
  }

  private func screenRow(of row: Int) -> Int? {
    var coordinate = GhosttyPointCoordinate()

    guard var cell = gridRef(column: 0, row: row),
      ghostty_terminal_point_from_grid_ref(handle, &cell, GHOSTTY_POINT_TAG_SCREEN, &coordinate) == GHOSTTY_SUCCESS
    else { return nil }

    return Int(coordinate.y)
  }

  private func wraps(_ row: Int) -> Bool {
    var data = GhosttyRow()
    var wraps = false

    guard var cell = gridRef(column: 0, row: row, in: GHOSTTY_POINT_TAG_SCREEN),
      ghostty_grid_ref_row(&cell, &data) == GHOSTTY_SUCCESS
    else { return false }

    ghostty_row_get(data, GHOSTTY_ROW_DATA_WRAP, &wraps)

    return wraps
  }

  // oxlint-disable-next-line visor/comments -- Ghostty keeps an empty cell beside a wide character
  /// Nil for the empty half of a wide character, which is no gap in the text.
  private func written(column: Int, row: Int) -> String? {
    var data = GhosttyCell()
    var wide = GHOSTTY_CELL_WIDE_NARROW
    var scalars = [UInt32](repeating: 0, count: 16)
    var count = 0

    guard var cell = gridRef(column: column, row: row, in: GHOSTTY_POINT_TAG_SCREEN),
      ghostty_grid_ref_cell(&cell, &data) == GHOSTTY_SUCCESS
    else { return nil }

    ghostty_cell_get(data, GHOSTTY_CELL_DATA_WIDE, &wide)

    guard wide != GHOSTTY_CELL_WIDE_SPACER_TAIL, wide != GHOSTTY_CELL_WIDE_SPACER_HEAD else { return nil }

    ghostty_grid_ref_graphemes(&cell, &scalars, scalars.count, &count)

    let text = String(String.UnicodeScalarView(scalars.prefix(count).compactMap(Unicode.Scalar.init)))

    return text.isEmpty ? " " : text
  }
}
