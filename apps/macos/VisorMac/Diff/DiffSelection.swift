import AppKit

final class DiffSelection {
  struct Spot: Comparable {
    let block: Int
    let row: Int
    let offset: Int

    static func < (lhs: Self, rhs: Self) -> Bool {
      (lhs.block, lhs.row, lhs.offset) < (rhs.block, rhs.row, rhs.offset)
    }
  }

  private let codes: [DiffCode]
  private let views = NSHashTable<DiffCodeView>.weakObjects()
  private(set) var column = DiffColumn.left
  private var anchor: Spot?
  private var head: Spot?

  init(codes: [DiffCode]) { self.codes = codes }

  var isEmpty: Bool { anchor == head }

  func shows(in view: DiffCodeView) { views.add(view) }

  func begin(at spot: Spot, in column: DiffColumn) {
    self.column = column
    anchor = spot
    head = spot
    redraw()
  }

  func extend(to spot: Spot) {
    guard head != spot else { return }

    head = spot
    redraw()
  }

  func clear() {
    guard anchor != nil else { return }

    anchor = nil
    head = nil
    redraw()
  }

  func selectAll(in column: DiffColumn) {
    guard let last = codes.last, let row = last.rows.indices.last else { return }

    begin(at: Spot(block: 0, row: 0, offset: 0), in: column)
    extend(to: Spot(block: last.place, row: row, offset: .max))
  }

  func range(block: Int, row: Int, length: Int) -> Range<Int>? {
    guard let anchor, let head, anchor != head else { return nil }

    let (from, to) = (min(anchor, head), max(anchor, head))

    guard (from.block, from.row) <= (block, row), (block, row) <= (to.block, to.row) else { return nil }

    let start = (from.block, from.row) == (block, row) ? min(from.offset, length) : 0
    let end = (to.block, to.row) == (block, row) ? min(to.offset, length) : length

    return start..<max(start, end)
  }

  func endsLine(block: Int, row: Int) -> Bool {
    guard let anchor, let head else { return false }

    let to = max(anchor, head)

    return (block, row) < (to.block, to.row)
  }

  var text: String {
    codes.flatMap { code in
      code.rows.indices.compactMap { row -> String? in
        guard let side = code.side(DiffCell(row: row, column: column)),
          let range = range(block: code.place, row: row, length: side.text.utf16.count)
        else { return nil }

        return side.copied(range)
      }
    }
    .joined(separator: "\n")
  }

  func view(nearest point: NSPoint) -> DiffCodeView? {
    views.allObjects.filter { $0.window != nil }.min { distance(from: point, to: $0) < distance(from: point, to: $1) }
  }

  private func distance(from point: NSPoint, to view: DiffCodeView) -> CGFloat {
    let y = view.convert(point, from: nil).y

    return max(view.bounds.minY - y, y - view.bounds.maxY, 0)
  }

  private func redraw() { for view in views.allObjects { view.needsDisplay = true } }
}
