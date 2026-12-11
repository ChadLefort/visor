import SwiftUI
import VisorKit

struct FoldingSection<Row: View>: View {
  let title: String
  let symbol: String
  let key: String
  let items: [Ticket]
  var newChat: (label: String, start: () -> Void)?
  var pinning: RowPlaces?
  let folds: Folds
  @ViewBuilder let row: (Ticket) -> Row

  var body: some View {
    GroupHeader(
      title: title, count: items.count, closed: folds.contains(key), fold: { folds.toggle(key) }, newChat: newChat
    ) {
      Image(systemName: symbol).font(.subheadline).frame(width: 20)
    }
    .cardHeader()
    .pinLanding(pinning)

    if !folds.contains(key) {
      SwipeCard(inset: ConversationRow.inset) { ForEach(items) { row($0) } }
    }
  }
}
