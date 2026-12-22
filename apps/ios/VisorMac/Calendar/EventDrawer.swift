import SwiftUI
import VisorKit

struct EventDrawer: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let event: Occurrence
  let reminder: String?
  let changed: () -> Void
  let close: () -> Void
  @State private var editing = false
  @State private var deleting = false

  var body: some View {
    VStack(spacing: 0) {
      EventPanelHeader(tint: EventRow.tint(event)) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(event.title).lineLimit(3).textSelection(.enabled).accessibilityAddTraits(.isHeader)
          Text(event.calendarName).font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }

      EventPanelRows { details }

      DrawerFooter { actions }
    }
    .entryEditor(isPresented: $editing) {
      if case .visor(let visor) = event.source {
        MacEventEditor(
          event: visor, day: event.start, reminder: reminder,
          saved: {
            changed()
            close()
          },
          close: {
            editing = false
          })
      }
    }
  }

  @ViewBuilder private var details: some View {
    EventPanelRow("clock") { Text(EventWhen.text(start: event.start, end: event.end, allDay: event.allDay)) }

    if let location = event.location {
      EventPanelRow("mappin.and.ellipse") { Text(location).textSelection(.enabled) }
    }

    if let remind {
      EventPanelRow("bell") { Text(remind) }
    }

    if let notes = event.notes {
      EventPanelRow("text.alignleft") { MarkdownText(text: notes) }
    }

    if case .visor(let visor) = event.source, let keys = visor.links?.conversationKeys, !keys.isEmpty {
      EventPanelRow("bubble.left") {
        VStack(alignment: .leading, spacing: Space.xs) {
          ForEach(keys, id: \.self) { key in
            Button(app.conversation(key)?.summary ?? key) {
              close()
              app.path.append(.conversation(key))
            }
            .buttonStyle(.plain)
            .foregroundStyle(Palette.accent)
            .lineLimit(1)
          }
        }
      }
    }
  }

  private var remind: String? {
    guard case .visor(let visor) = event.source else { return nil }

    return visor.reminder.flatMap(EventReminder.init)?.label
      ?? EventReminder.defaultLabel(allDay: event.allDay, fallback: reminder)
  }

  @ViewBuilder private var actions: some View {
    if case .visor = event.source {
      Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
        .eventDeletion(event, isPresented: $deleting) {
          changed()
          close()
        }
      Button("Edit", systemImage: "pencil") { editing = true }.buttonStyle(BoardButtonStyle(prominent: true))
    }

    if case .google(let google) = event.source, let link = google.link.flatMap(URL.init(string:)) {
      Button("Open in Google Calendar", systemImage: "arrow.up.right.square") { openURL(link) }
    }
  }
}
