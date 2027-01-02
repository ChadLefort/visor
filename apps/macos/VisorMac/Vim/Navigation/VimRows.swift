import AppKit
import VisorKit

enum VimRows {
  static func stepSection(_ by: Int, in window: NSWindow?) {
    guard let table = window?.firstResponder as? any KeyedRows else { return }

    if let stops = VimListStopsView.stops(of: table) { return land(stops.section(by), of: stops, in: table) }

    let landings = landings(in: table)
    let from = table.selectedRow

    if let row = by > 0 ? landings.first(where: { $0 > from }) : landings.last(where: { $0 < from }) {
      select(row, in: table)
    }
  }

  static func step(_ by: Int, in table: any KeyedRows) {
    if stepStops(by, in: table) { return }

    let rows = rows(in: table)
    let from = table.selectedRow

    guard let row = by > 0 ? rows.first(where: { $0 > from }) : rows.last(where: { $0 < from }) else { return }

    table.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)

    if let scroll = table.scrollAround { VimScroller.reveal(table.pageRect(ofRow: row, in: scroll), in: scroll) }
  }

  static func move(_ motion: VimMotion, count: Int, in table: any KeyedRows) -> Bool {
    switch motion {
    case .first, .last:
      jump(last: motion == .last, in: table)
      return true
    case .down: return stepStops(count, in: table)
    case .up: return stepStops(-count, in: table)
    default: return false
    }
  }

  private static func stepStops(_ by: Int, in table: any KeyedRows) -> Bool {
    guard let stops = VimListStopsView.stops(of: table) else { return false }

    land(stops.step(by), of: stops, in: table)

    return true
  }

  private static func jump(last: Bool, in table: any KeyedRows) {
    if let stops = VimListStopsView.stops(of: table) {
      return land(last ? stops.all.indices.last : stops.all.indices.first, of: stops, in: table)
    }

    let rows = rows(in: table)

    if let row = last ? rows.last : rows.first { select(row, in: table) }
  }

  static func offersSections(in window: NSWindow?) -> Bool {
    guard let table = window?.firstResponder as? any KeyedRows else { return false }

    return VimListStopsView.stops(of: table) != nil || !landings(in: table).isEmpty
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI gives a first section without a header a heading row of its own, so stops and table rows line up from the end
  private static func land(_ index: Int?, of stops: VimListStops, in table: any KeyedRows) {
    guard let index else { return }

    stops.land(stops.all[index].id)

    let drawn = (0..<table.numberOfRows).filter { isHeading($0, in: table) || selectable($0, in: table) }
    let at = index + drawn.count - stops.all.count

    if drawn.indices.contains(at), let scroll = table.scrollAround {
      VimScroller.reveal(table.pageRect(ofRow: drawn[at], in: scroll), in: scroll)
    }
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
