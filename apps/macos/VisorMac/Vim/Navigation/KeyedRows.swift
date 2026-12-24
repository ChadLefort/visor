import AppKit

@MainActor
protocol KeyedRows: NSView {
  var numberOfRows: Int { get }
  var selectedRow: Int { get }
  func rect(ofRow row: Int) -> NSRect
  func selectRowIndexes(_ indexes: IndexSet, byExtendingSelection extend: Bool)
  func scrollRowToVisible(_ row: Int)
}

extension NSTableView: KeyedRows {}

extension KeyedRows {
  func pageRect(ofRow row: Int, in scroll: NSScrollView) -> NSRect {
    convert(rect(ofRow: row), to: scroll.documentView)
  }
}
