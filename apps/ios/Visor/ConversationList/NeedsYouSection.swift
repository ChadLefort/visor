import SwiftUI
import VisorKit

private let shownBeforeMore = 6

struct NeedsYouSection<Row: View>: View {
  let items: [Ticket]
  @Binding var showAll: Bool
  let folds: Folds
  @ViewBuilder let row: (Ticket) -> Row

  var body: some View {
    if !items.isEmpty {
      GroupHeader(
        title: "Needs you", count: items.count, closed: folds.contains(Folds.needs),
        fold: { folds.toggle(Folds.needs) }
      ) {
        Image(systemName: Place.needs.symbol).font(.subheadline).frame(width: 20)
      }
      .cardHeader()

      if !folds.contains(Folds.needs) {
        SwipeCard(inset: ConversationRow.inset) { ForEach(folds.needs(items, showAll: showAll)) { row($0) } }

        if items.count > shownBeforeMore && !showAll {
          Button("Show \(items.count - shownBeforeMore) more") { withAnimation { showAll = true } }
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 16)
            .padding(.top, 12)
        }
      }
    }
  }
}

extension Folds {
  func needs(_ items: [Ticket], showAll: Bool) -> [Ticket] {
    contains(Self.needs) ? [] : showAll ? items : Array(items.prefix(shownBeforeMore))
  }
}
