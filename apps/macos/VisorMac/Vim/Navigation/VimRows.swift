import AppKit

enum VimRows {
  static func stepSection(_ by: Int, in window: NSWindow?) {
    guard let table = window?.firstResponder as? any KeyedRows else { return }

    let landings = landings(in: table)
    let from = table.selectedRow

    if let row = by > 0 ? landings.first(where: { $0 > from }) : landings.last(where: { $0 < from }) {
      select(row, in: table)
    }
  }

  static func step(_ by: Int, in table: any KeyedRows) {
    let rows = rows(in: table)
    let from = table.selectedRow

    guard let row = by > 0 ? rows.first(where: { $0 > from }) : rows.last(where: { $0 < from }) else { return }

    table.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)

    guard let scroll = table.enclosingScrollView else { return }

    let rect = table.pageRect(ofRow: row, in: scroll)
    let shown = scroll.documentVisibleRect

    if rect.maxY > shown.maxY {
      VimScroller.move(scroll, to: rect.maxY - shown.height)
    } else if rect.minY < shown.minY {
      VimScroller.move(scroll, to: rect.minY)
    }
  }

  static func jump(last: Bool, in table: any KeyedRows) {
    let rows = rows(in: table)

    if let row = last ? rows.last : rows.first { select(row, in: table) }
  }

  static func offersSections(in window: NSWindow?) -> Bool {
    guard let table = window?.firstResponder as? any KeyedRows else { return false }

    return !landings(in: table).isEmpty
  }

  private static func rows(in table: any KeyedRows) -> [Int] {
    (0..<table.numberOfRows).filter { selectable($0, in: table) && !isHeading($0, in: table) }
  }

  private static func select(_ row: Int, in table: any KeyedRows) {
    table.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)
    table.scrollRowToVisible(row)
  }

  private static func landings(in table: any KeyedRows) -> [Int] {
    var landings: [Int] = []
    var heading = false

    for row in 0..<table.numberOfRows {
      if isHeading(row, in: table) || !selectable(row, in: table) {
        heading = true
      } else if heading {
        landings.append(row)
        heading = false
      }
    }

    return landings
  }

  private static func isHeading(_ row: Int, in rows: any KeyedRows) -> Bool {
    guard let table = rows as? NSTableView else { return false }

    if let outline = table as? NSOutlineView, let item = outline.item(atRow: row) {
      return outline.delegate?.outlineView?(outline, isGroupItem: item) == true
    }

    return table.delegate?.tableView?(table, isGroupRow: row) == true
  }

  private static func selectable(_ row: Int, in rows: any KeyedRows) -> Bool {
    guard let table = rows as? NSTableView else { return true }

    if let outline = table as? NSOutlineView, let item = outline.item(atRow: row) {
      return outline.delegate?.outlineView?(outline, shouldSelectItem: item) != false
    }

    return table.delegate?.tableView?(table, shouldSelectRow: row) != false
  }
}
