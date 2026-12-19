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
    ViewThatFits(in: .vertical) {
      details
      ScrollView { details }.scrollBounceBehavior(.basedOnSize)
    }
    .entryEditor(isPresented: $editing) {
      if case .visor(let visor) = event.source {
        EventEditor(event: visor, day: event.start, reminder: reminder) {
          changed()
          close()
        } close: {
          editing = false
        }
      }
    }
  }

  private var details: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      header

      DrawerCard("When") {
        Label(EventWhen.text(start: event.start, end: event.end, allDay: event.allDay), systemImage: "clock")
          .eventRow()
        if let location = event.location {
          Label(location, systemImage: "mappin.and.ellipse").eventRow().cardHairline()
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

      actions
    }
    .padding(Space.lg)
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Text(event.title).font(.system(size: 20, weight: .semibold)).foregroundStyle(Palette.text)
          .fixedSize(horizontal: false, vertical: true)

        Spacer(minLength: 0)

        Button("Close", systemImage: "xmark", action: close)
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .help("Close (Esc)")
      }

      Label(event.calendarName, systemImage: calendarSymbol)
        .font(.system(size: 12.5, weight: .medium))
        .foregroundStyle(Palette.text)
        .labelStyle(TintedIconLabel(tint: EventRow.tint(event)))
        .padding(.horizontal, 10)
        .frame(height: 26)
        .background(EventRow.tint(event).opacity(0.16), in: .capsule)
    }
  }

  private var calendarSymbol: String {
    switch event.source {
    case .home, .google: CalendarIcon.calendar.symbol
    case .visor, .planned: "circle.fill"
    }
  }

  @ViewBuilder private var actions: some View {
    HStack(spacing: Space.xs) {
      if case .visor = event.source {
        Button("Edit", systemImage: "pencil") { editing = true }.buttonStyle(BoardButtonStyle(prominent: true))
        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
          .buttonStyle(BoardButtonStyle())
          .eventDeletion(event, isPresented: $deleting) {
            changed()
            close()
          }
      }

      if case .google(let google) = event.source, let link = google.link.flatMap(URL.init(string:)) {
        Button("Open in Google Calendar", systemImage: "arrow.up.right.square") { openURL(link) }
          .buttonStyle(BoardButtonStyle())
      }
    }
  }
}

extension View {
  fileprivate func eventRow() -> some View { frame(maxWidth: .infinity, minHeight: 38, alignment: .leading) }
}
