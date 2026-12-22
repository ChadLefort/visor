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
  @State private var chosen: EventReminder?

  init(event: Occurrence, reminder: String?, changed: @escaping () -> Void, close: @escaping () -> Void) {
    self.event = event
    self.reminder = reminder
    self.changed = changed
    self.close = close
    _chosen = State(initialValue: event.reminder)
  }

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

    switch event.source {
    case .visor:
      EventPanelRow("bell") {
        Text(event.reminder?.label ?? EventReminder.defaultLabel(allDay: event.allDay, fallback: reminder))
      }
    case .home(let external), .google(let external):
      EventPanelRow("bell") {
        EventPanelField("Remind me") {
          BoardPicker(
            title: "Remind me", selection: Binding(get: { chosen }, set: { remind($0, of: external) }),
            choices: EventReminder.choices(allDay: event.allDay, fallback: reminder))
        }
      }
    case .planned: EmptyView()
    }

    if let notes = event.notes {
      EventPanelRow("text.alignleft") {
        MarkdownText(text: notes).alignmentGuide(.firstTextBaseline) { $0[.top] + 14 }
      }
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

    if case .visor(let visor) = event.source {
      EventPanelRow("sparkles") {
        AgentWork(item: ScheduledItem(visor)) { request in
          var request = request

          request.link = .event(PlanningEvent(visor))
          start(request)
        }
      }
    }
  }

  private func start(_ request: NewChatRequest) {
    close()
    app.compose = request
  }

  // Visor keeps this reminder, since the event itself is Home Assistant's or Google's.
  private func remind(_ next: EventReminder?, of external: ExternalEvent) {
    let before = chosen

    chosen = next

    Task {
      if await app.attempt("Couldn't change the reminder", { try await $0.remind(external, next) }) == nil {
        chosen = before
      } else {
        changed()
      }
    }
  }

  @ViewBuilder private var actions: some View {
    switch event.source {
    case .visor:
      Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
        .eventDeletion(event, isPresented: $deleting) {
          changed()
          close()
        }
      Button("Edit", systemImage: "pencil") { editing = true }.buttonStyle(BoardButtonStyle(prominent: true))
    case .home, .google:
      if case .google(let google) = event.source, let link = google.link.flatMap(URL.init(string:)) {
        Button("Open in Google Calendar", systemImage: "arrow.up.right.square") { openURL(link) }
      }

      StartChatButton { request in
        var request = request

        request.text = event.prompt
        start(request)
      }
      .buttonStyle(BoardButtonStyle(prominent: true))
    case .planned: EmptyView()
    }
  }
}
