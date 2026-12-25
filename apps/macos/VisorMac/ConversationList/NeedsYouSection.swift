import SwiftUI
import VisorKit

struct NeedsYouSection<Row: View>: View {
  let items: [Ticket]
  @Binding var showAll: Bool
  let folds: Folds
  @ViewBuilder let row: (Ticket) -> Row

  var body: some View {
    if !items.isEmpty {
      let open = !folds.contains(Folds.needs)
      let more = items.count > Folds.needsShown

      GroupHeader(
        title: "Needs you", count: items.count, closed: !open, fold: { folds.toggle(Folds.needs) },
        link: open && more
          ? (showAll ? "Show fewer" : "All \(items.count)", { DeskMotion.panel { showAll.toggle() } }) : nil
      ) {
        Image(systemName: Place.needs.symbol).font(.system(size: 15))
      }
      .cardHeader(open: open)

      if open { CardRows(items: folds.needs(items, showAll: showAll), row: row) }
    }
  }
}

extension GhostGroup {
  init(needs items: [Ticket], folds: Folds) {
    self.init(
      title: "Needs you", symbol: Place.needs.symbol, items: Array(items.prefix(Folds.needsShown)),
      open: !folds.contains(Folds.needs))
  }
}

struct NeedsYouRowLabel: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    if let row = app.live.needs.rows.first(where: { $0.conversation == item.key }) {
      HStack(spacing: 14) {
        NeedIcon(row: row).frame(width: ConversationRowLabel.iconWidth)
        RowTitle(title: row.title, detail: row.subtitle)
        Spacer(minLength: Space.md)

        if let action = row.shownPrimary {
          Button(action.label) { app.act(action, on: row) }.buttonStyle(BoardButtonStyle(small: true)).fixedSize()
        } else {
          Button("Reply") { app.openNeed(row) }.buttonStyle(BoardButtonStyle(small: true)).fixedSize()
        }
      }
      .help(row.title)
    } else {
      ConversationRowLabel(item: item)
    }
  }
}
