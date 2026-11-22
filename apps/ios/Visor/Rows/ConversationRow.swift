import SwiftUI
import VisorKit

struct ConversationRow: View {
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

/// Snooze and archive, from a conversation row's swipe or its menu.
struct ConversationSwipes: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    Button("Archive", systemImage: "archivebox") { app.archive(item.key) }
      .tint(Palette.blue)

    Menu {
      SnoozeOptions(key: item.key)
    } label: {
      Label("Snooze", systemImage: "alarm")
    }
    .tint(Palette.active)
  }
}
