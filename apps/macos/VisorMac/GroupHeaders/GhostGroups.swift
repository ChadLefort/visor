import SwiftUI
import VisorKit

struct GhostGroup {
  let title: String
  let symbol: String
  let items: [Ticket]
  var open = true
  var wash: Color?
}

struct GhostGroups: View {
  let label: String
  let groups: [GhostGroup]

  var body: some View {
    ForEach(Array(groups.enumerated()), id: \.offset) { place, group in
      let open = group.open && !group.items.isEmpty

      GroupHeader(
        title: group.title, count: group.items.count, closed: !open, fold: {},
        icon: { Image(systemName: group.symbol).font(.system(size: 15)) }
      )
      .ghost(place * 3, label: place == 0 ? label : nil)
      .cardHeader(open: open, wash: group.wash)

      if open {
        ForEach(Array(group.items.enumerated()), id: \.offset) { index, item in
          ConversationRowLabel(item: item)
            .ghost(place * 3 + index + 1)
            .frame(minHeight: ConversationRowLabel.height)
            .selectionDisabled()
            .cardRow(last: index == group.items.count - 1)
        }
      }
    }
  }
}
