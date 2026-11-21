import SwiftUI
import VisorKit

extension View {
  /// A conversation's long-press menu, as the web's row menu: pin, snooze, archive, rename and remove.
  func conversationMenu(_ item: Ticket) -> some View { modifier(ConversationMenu(item: item)) }
}

private struct ConversationMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket
  @State private var renaming = false
  @State private var removing = false
  @State private var title = ""

  func body(content: Content) -> some View {
    let pinned = app.dashboard?.pinned(item.key) ?? false

    content
      .contextMenu {
        Section {
          Button(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin") { app.pin(item.key, !pinned) }

          if item.snoozed != nil {
            Button("Unsnooze", systemImage: "alarm.waves.left.and.right") { app.unsnooze(item.key) }
          } else {
            Menu("Snooze", systemImage: "alarm") { SnoozeOptions(key: item.key) }
          }

          Button(
            item.isArchived ? "Unarchive" : "Archive", systemImage: item.isArchived ? "tray.and.arrow.up" : "archivebox"
          ) {
            app.archive(item.key, !item.isArchived)
          }

          if item.isChat {
            Button("Rename", systemImage: "pencil") {
              title = item.summary
              renaming = true
            }
          }
        }

        Section {
          if let key = item.shownKey {
            Button("Copy \(key)", systemImage: "doc.on.doc") { UIPasteboard.general.string = key }
          }

          if item.status == .running {
            Button("Stop", systemImage: "stop") { app.stop(item.key) }
          }
        }

        Section {
          Button(item.isChat ? "Remove chat" : "Remove", systemImage: "trash", role: .destructive) { removing = true }
        }
      } preview: {
        ConversationPreview(item: item)
      }
      .alert("Rename chat", isPresented: $renaming) {
        TextField("Title", text: $title)
        Button("Rename") { app.rename(item.key, to: title.trimmingCharacters(in: .whitespaces)) }
          .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
        Button("Cancel", role: .cancel) {}
      }
      .confirmationDialog(
        item.isChat ? "Remove this chat?" : "Remove this conversation?", isPresented: $removing,
        titleVisibility: .visible
      ) {
        Button("Remove", role: .destructive) { app.remove(item.key) }
      } message: {
        Text("Visor stops it and it leaves the list. Its files stay where they are.")
      }
  }
}

/// The times a conversation can snooze until, for a row's menu and its swipe.
struct SnoozeOptions: View {
  @Environment(AppModel.self) private var app
  let key: String

  var body: some View {
    Button("In an hour") { app.snooze(key, until: .now.addingTimeInterval(3600)) }
    Button("This evening") { app.snooze(key, until: Self.next(18)) }
    Button("Tomorrow morning") { app.snooze(key, until: Self.next(9).addingTimeInterval(86_400)) }
    Button("Next week") { app.snooze(key, until: Self.next(9).addingTimeInterval(7 * 86_400)) }
  }

  // The hour's next time: today's, unless it has passed.
  private static func next(_ hour: Int) -> Date {
    let date = Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: .now) ?? .now

    return date > .now ? date : date.addingTimeInterval(86_400)
  }
}

/// What a long press shows above the menu: the conversation's title, where it is and what it's doing.
private struct ConversationPreview: View {
  let item: Ticket

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        StatusIcon(ticket: item)
        if let key = item.shownKey { Text(key).font(.mono(13)).foregroundStyle(Palette.dim) }
      }

      Text(item.summary).font(.headline).foregroundStyle(Palette.text).lineLimit(3)

      Text(item.question ?? item.statusLine).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(4)
    }
    .padding(16)
    .frame(width: 320, alignment: .leading)
    .background(Palette.panel)
  }
}
