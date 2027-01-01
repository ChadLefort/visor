import SwiftUI
import VisorKit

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
      .listHeader()

      if !folds.contains(Folds.needs) {
        RowGroup(inset: ConversationRow.inset) { ForEach(folds.needs(items, showAll: showAll)) { row($0) } }

        if items.count > NeedRow.shownFirst && !showAll {
          Button("Show \(items.count - NeedRow.shownFirst) more") { withAnimation { showAll = true } }
            .buttonStyle(.borderless)
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 16)
            .padding(.top, 12)
        }
      }
    }
  }
}
