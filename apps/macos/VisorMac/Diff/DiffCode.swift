import AppKit
import CoreText
import VisorKit

enum DiffMetrics {
  static let fontSize: CGFloat = 13.5
  static let gutter: CGFloat = numberWidth + Space.sm + markWidth
  static let height: CGFloat = 28
  static let numberWidth: CGFloat = 40
  static let markStart: CGFloat = numberWidth + Space.sm
  static let markWidth: CGFloat = 18
  static let trailing: CGFloat = Space.md
  static let textTop: CGFloat = 5
  static let textHeight: CGFloat = 18
  static let lineStep: CGFloat = 24
  private static let tabColumns = 4

  static let fonts = TerminalFonts(size: fontSize)
  static let advance = ("0" as NSString).size(withAttributes: [.font: fonts.regular]).width
  static let baseline = (textTop + fonts.regular.ascender).rounded()

  static let paragraph: NSParagraphStyle = {
    let style = NSMutableParagraphStyle()

    style.tabStops = []
    style.defaultTabInterval = advance * CGFloat(tabColumns)

    return style
  }()

  static func breaks(_ text: String, in width: CGFloat) -> [CFRange]? {
    let bytes = Array(text.utf8)
    let tabs = bytes.count { $0 == UInt8(ascii: "\t") }

    guard CGFloat(bytes.count + tabs * (tabColumns - 1)) * advance > width else { return nil }

    if tabs == 0, bytes.allSatisfy({ $0 < 0x80 }) { return wrapped(bytes, columns: max(Int(width / advance), 1)) }

    let length = text.utf16.count
    let typesetter = CTTypesetterCreateWithAttributedString(
      NSAttributedString(string: text, attributes: [.font: fonts.regular, .paragraphStyle: paragraph]))
    var ranges: [CFRange] = []
    var start = 0

    while start < length {
      let count = max(CTTypesetterSuggestLineBreak(typesetter, start, Double(max(width, advance))), 1)

      ranges.append(CFRange(location: start, length: count))
      start += count
    }

    return ranges.count > 1 ? ranges : nil
  }

  // oxlint-disable-next-line visor/comments -- CoreText shapes the whole line before it can suggest a break
  /// Wraps plain text by counting, since every character is as wide: after the last space that fits, or mid-word.
  private static func wrapped(_ bytes: [UInt8], columns: Int) -> [CFRange] {
    let space = UInt8(ascii: " ")
    var ranges: [CFRange] = []
    var start = 0

    while start < bytes.count {
      var end = min(start + columns, bytes.count)

      if end < bytes.count, bytes[end] == space {
        end = bytes[end...].firstIndex { $0 != space } ?? bytes.count
      } else if end < bytes.count, let gap = bytes[start..<end].lastIndex(of: space),
        bytes[start..<gap].contains(where: { $0 != space })
      {
        end = gap + 1
      }

      ranges.append(CFRange(location: start, length: end - start))
      start = end
    }

    return ranges
  }
}

enum DiffColumn { case left, right }

struct DiffCell: Hashable {
  let row: Int
  let column: DiffColumn
}

final class DiffCode: Identifiable {
  struct Fit {
    let width: CGFloat
    fileprivate(set) var tops: [CGFloat] = [0]
    fileprivate(set) var breaks: [DiffCell: [CFRange]] = [:]

    var height: CGFloat { tops[tops.count - 1] }

    func rows(in span: ClosedRange<CGFloat>) -> Range<Int> {
      let first = tops.lastIndex { $0 <= span.lowerBound } ?? 0
      let last = tops.firstIndex { $0 >= span.upperBound } ?? tops.count - 1

      return min(first, tops.count - 1)..<max(last, min(first, tops.count - 1))
    }

    func row(at y: CGFloat) -> Int { min(max((tops.lastIndex { $0 <= y } ?? 0), 0), max(tops.count - 2, 0)) }
  }

  let id: String
  let place: Int
  let rows: [DiffCodeRow]
  let columns: [DiffColumn]
  private(set) var fit = Fit(width: 0)

  init(id: String, place: Int, layout: DiffLayout, rows: [DiffCodeRow]) {
    self.id = id
    self.place = place
    self.rows = rows
    columns = layout == .split ? [.left, .right] : [.left]
  }

  func side(_ cell: DiffCell) -> DiffSide? {
    guard rows.indices.contains(cell.row) else { return nil }

    return cell.column == .left ? rows[cell.row].left : rows[cell.row].right
  }

  func number(_ cell: DiffCell) -> Int? {
    guard let line = side(cell)?.line else { return nil }

    if columns.count == 1 { return line.new ?? line.old }

    return cell.column == .left ? line.old : line.new
  }

  func fit(to width: CGFloat) {
    guard fit.width != width else { return }

    var next = Fit(width: width)

    for row in rows.indices {
      var lines = 1

      for column in columns {
        let cell = DiffCell(row: row, column: column)
        let room = span(of: column, in: width).width - DiffMetrics.gutter - DiffMetrics.trailing

        guard let text = side(cell)?.text, let breaks = DiffMetrics.breaks(text, in: room) else { continue }

        next.breaks[cell] = breaks
        lines = max(lines, breaks.count)
      }

      next.tops.append(next.height + DiffMetrics.height + CGFloat(lines - 1) * DiffMetrics.lineStep)
    }

    fit = next
  }

  func frame(of cell: DiffCell) -> CGRect {
    guard fit.tops.indices.contains(cell.row + 1) else { return .zero }

    let span = span(of: cell.column, in: fit.width)
    let top = fit.tops[cell.row]

    return CGRect(x: span.x, y: top, width: span.width, height: fit.tops[cell.row + 1] - top)
  }

  func column(at x: CGFloat) -> DiffColumn { columns.last { span(of: $0, in: fit.width).x <= x } ?? .left }

  private func span(of column: DiffColumn, in width: CGFloat) -> (x: CGFloat, width: CGFloat) {
    guard columns.count == 2 else { return (0, width) }

    let half = max(((width - 1) / 2).rounded(.down), 0)

    return column == .left ? (0, half) : (half + 1, max(width - half - 1, 0))
  }
}
