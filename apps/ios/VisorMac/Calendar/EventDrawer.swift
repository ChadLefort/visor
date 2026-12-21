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
      DrawerHeader {
        EmptyView()
      } title: {
        Text(event.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(2)
          .accessibilityAddTraits(.isHeader)
      } actions: {
        EmptyView()
      }

      ScrollView { details }.scrollBounceBehavior(.basedOnSize).scrollEdgeFades()
        .frame(maxHeight: .infinity, alignment: .top)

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
          deleted: {
            changed()
            close()
          },
          close: {
            editing = false
          })
      }
    }
  }

  private var details: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      calendarChip

      DrawerCard("When") {
        Label(EventWhen.text(start: event.start, end: event.end, allDay: event.allDay), systemImage: "clock")
          .eventRow()
        if let location = event.location {
          Label(location, systemImage: "mappin.and.ellipse").eventRow().cardHairline()
        }
        if let remind {
          HStack {
            Label("Reminder", systemImage: "bell")
            Spacer(minLength: Space.sm)
            Text(remind).foregroundStyle(Palette.muted)
          }
          .eventRow()
          .cardHairline()
        }
      }

      if let notes = event.notes {
        DrawerCard("Notes") {
          MarkdownText(text: notes).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, Space.xxs)
        }
      }

      if case .visor(let visor) = event.source, let keys = visor.links?.conversationKeys, !keys.isEmpty {
        DrawerCard("Conversations") {
          ForEach(keys, id: \.self) { key in
            Button {
              close()
              app.path.append(.conversation(key))
            } label: {
              Label(app.conversation(key)?.summary ?? key, systemImage: "bubble.left").lineLimit(1).eventRow()
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .cardHairline()
          }
        }
      }
    }
    .padding(DrawerLook.side)
  }

  private var calendarChip: some View {
    Label(event.calendarName, systemImage: calendarSymbol)
      .font(.system(size: 12.5, weight: .medium))
      .foregroundStyle(Palette.text)
      .labelStyle(TintedIconLabel(tint: EventRow.tint(event)))
      .padding(.horizontal, 10)
      .frame(height: 26)
      .background(EventRow.tint(event).opacity(0.16), in: .capsule)
  }

  private var remind: String? {
    guard case .visor(let visor) = event.source else { return nil }

    return visor.reminder.flatMap(EventReminder.init)?.label
      ?? EventReminder.defaultLabel(allDay: event.allDay, fallback: reminder)
  }

  private var calendarSymbol: String {
    switch event.source {
    case .home, .google: CalendarIcon.calendar.symbol
    case .visor, .planned: "circle.fill"
    }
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

extension View {
  fileprivate func eventRow() -> some View { frame(maxWidth: .infinity, minHeight: 38, alignment: .leading) }
}
