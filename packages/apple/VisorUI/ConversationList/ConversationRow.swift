import SwiftUI
import VisorKit

struct ConversationRow: View {
  static let inset: CGFloat = 46

  static func when(_ date: Date) -> String {
    DayTime.text(
      date,
      otherwise: date.timeIntervalSinceNow < 6 * 86_400
        ? .dateTime.weekday(.abbreviated) : .dateTime.month(.abbreviated).day())
  }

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

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)

      VmMark(vm: item.vm)

      if let trailing {
        Text(trailing).font(.subheadline).foregroundStyle(Palette.dim)
      } else if let key = item.shownKey {
        Text(key).font(.mono(13)).foregroundStyle(Palette.dim).fixedSize()
      }
    }
  }
}
