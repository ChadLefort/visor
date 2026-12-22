import SwiftUI
import VisorKit

struct FoldingSection<Row: View>: View {
  let title: String
  let symbol: String
  let key: String
  let items: [Ticket]
  var newChat: (label: String, start: () -> Void)?
  var places: RowPlaces?
  var takes: ((String) -> Bool)?
  var continues = false
  let folds: Folds
  @ViewBuilder let row: (Ticket) -> Row

  var body: some View {
    let open = !folds.contains(key)
    let header = GroupHeader(
      title: title, count: items.count, closed: !open, fold: { folds.toggle(key) }, newChat: newChat,
      icon: { Image(systemName: symbol).font(.system(size: 15)) }
    )

    Group {
      if let takes { header.listDropTarget(takes) } else { header }
    }
    .cardHeader(open: open && (continues || !items.isEmpty))

    if open {
      CardRows(items: items, places: places, continues: continues, row: row)
    }
  }
}
