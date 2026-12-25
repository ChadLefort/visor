import AppKit
import SwiftUI

@MainActor
@Observable
final class PageRowsFocus {
  fileprivate(set) var held = false
  @ObservationIgnored fileprivate weak var view: PageRowsView?

  func take() { view?.window?.makeFirstResponder(view) }
}

// oxlint-disable-next-line visor/comments -- an NSTableView inside a SwiftUI ScrollView has the whole page laid out again as its rows scroll in
/// Gives rows a page draws itself the keys of a table: it goes behind them, as large as they are together.
struct PageRows: NSViewRepresentable {
  let count: Int
  let height: CGFloat
  let selected: Int?
  let focus: PageRowsFocus
  let select: (Int) -> Void
  let open: (Int) -> Void

  func makeNSView(context: Context) -> PageRowsView { PageRowsView() }

  func updateNSView(_ view: PageRowsView, context: Context) {
    focus.view = view
    view.show(self)
  }
}

final class PageRowsView: NSView, KeyedRows {
  private var rows: PageRows?
  private(set) var selectedRow = -1

  var numberOfRows: Int { rows?.count ?? 0 }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  func show(_ rows: PageRows) {
    self.rows = rows

    let row = rows.selected ?? -1

    guard row != selectedRow else { return }

    selectedRow = row

    // oxlint-disable-next-line visor/comments -- SwiftUI forbids changing observed state while it updates a view
    Task { announceSelection() }
  }

  func rect(ofRow row: Int) -> NSRect {
    let height = rows?.height ?? 0

    return NSRect(x: 0, y: CGFloat(row) * height, width: bounds.width, height: height)
  }

  func selectRowIndexes(_ indexes: IndexSet, byExtendingSelection extend: Bool) {
    guard let rows, let row = indexes.first, row < rows.count, row != selectedRow else { return }

    selectedRow = row
    rows.select(row)
    announceSelection()
  }

  func scrollRowToVisible(_ row: Int) { scrollToVisible(rect(ofRow: row)) }

  override func becomeFirstResponder() -> Bool {
    rows?.focus.held = true

    return super.becomeFirstResponder()
  }

  override func resignFirstResponder() -> Bool {
    rows?.focus.held = false

    return super.resignFirstResponder()
  }

  override func keyDown(with event: NSEvent) {
    let far = !event.modifierFlags.isDisjoint(with: [.command, .option])

    switch event.specialKey {
    case .downArrow: move(to: far ? numberOfRows - 1 : selectedRow + 1)
    case .upArrow: move(to: far ? 0 : selectedRow < 0 ? numberOfRows - 1 : selectedRow - 1)
    case .carriageReturn, .enter: if selectedRow >= 0 { rows?.open(selectedRow) }
    case .tab: window?.selectKeyView(following: self)
    case .backTab: window?.selectKeyView(preceding: self)
    default: interpretKeyEvents([event])
    }
  }

  private func move(to row: Int) {
    guard numberOfRows > 0 else { return }

    let row = min(max(row, 0), numberOfRows - 1)

    selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)
    scrollRowToVisible(row)
  }

  private func announceSelection() {
    NotificationCenter.default.post(name: NSTableView.selectionDidChangeNotification, object: self)
  }
}
