import SwiftUI
import VisorKit

struct ConversationRow: View {
  static let inset: CGFloat = 46

  let item: Ticket
  var trailing: String?
  var icon: String?

  var body: some View {
    HStack(spacing: 10) {
      if let icon {
        Image(systemName: icon).foregroundStyle(Palette.dim).frame(width: 20)
      } else {
        StatusIcon(ticket: item)
      }

      if let key = item.shownKey {
        Text(key).font(.mono(14)).foregroundStyle(Palette.dim)
      }

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)

      if let trailing {
        Text(trailing).font(.subheadline).foregroundStyle(Palette.dim)
      }
    }
  }
}
