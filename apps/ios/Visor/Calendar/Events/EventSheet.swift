import SwiftUI
import VisorKit

struct EventSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let event: Occurrence
  let reminder: String?
  let changed: () -> Void
  let close: () -> Void
  @State private var editing = false
  @State private var deleting = false

  var body: some View {
    NavigationStack {
      List {
        Section {
          VStack(alignment: .leading, spacing: 6) {
            Text(event.title).font(.title2.weight(.semibold)).foregroundStyle(Palette.text)
            Label(event.calendarName, systemImage: "circle.fill")
              .font(.subheadline).foregroundStyle(Palette.muted)
              .labelStyle(TintedIconLabel(tint: EventRow.tint(event)))
          }
          .padding(.vertical, 4)

          Label(when, systemImage: "clock")

          if let location = event.location { Label(location, systemImage: "mappin.and.ellipse") }
        }
        .listRowBackground(Palette.panel)

        if let notes = event.notes {
          Section("Notes") { MarkdownText(text: notes) }.listRowBackground(Palette.panel)
        }

        if case .visor(let visor) = event.source, let keys = visor.links?.conversationKeys, !keys.isEmpty {
          Section("Conversations") {
            ForEach(keys, id: \.self) { key in
              Button {
                close()
                app.path.append(.conversation(key))
              } label: {
                Label(app.conversation(key)?.summary ?? key, systemImage: "bubble.left")
              }
            }
          }
          .listRowBackground(Palette.panel)
        }

        if case .google(let google) = event.source, let link = google.link.flatMap(URL.init(string:)) {
          Section {
            Button("Open in Google Calendar", systemImage: "arrow.up.right.square") { openURL(link) }
          }
          .listRowBackground(Palette.panel)
        }

        if case .visor = event.source {
          Section {
            Button("Delete event", role: .destructive) { deleting = true }
              .eventDeletion(event, isPresented: $deleting) {
                changed()
                close()
              }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .scrollEdgeFades()
      .navigationTitle("Event")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { close() } }

        if case .visor = event.source {
          ToolbarItem(placement: .barTrailing) { Button("Edit") { editing = true } }
        }
      }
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

  private var when: String { EventWhen.text(start: event.start, end: event.end, allDay: event.allDay) }
}

extension View {
  func eventDeletion(_ event: Occurrence, isPresented: Binding<Bool>, deleted: @escaping () -> Void) -> some View {
    modifier(EventDeletion(event: event, isPresented: isPresented, deleted: deleted))
  }
}

private struct EventDeletion: ViewModifier {
  @Environment(AppModel.self) private var app
  let event: Occurrence
  @Binding var isPresented: Bool
  let deleted: () -> Void

  func body(content: Content) -> some View {
    content.confirmationDialog("Delete this event?", isPresented: $isPresented, titleVisibility: .visible) {
      Button("Delete", role: .destructive, action: delete)
    }
  }

  private func delete() {
    guard case .visor(let visor) = event.source else { return }

    Task {
      guard await app.attempt("Couldn't delete the event", { try await $0.delete(visor) }) != nil else { return }

      deleted()
    }
  }
}

struct EventEditor: View {
  @Environment(AppModel.self) private var app
  let event: VisorEvent?
  let reminderDefault: String?
  let calendars: CalendarList
  let saved: () -> Void
  let close: () -> Void
  @State private var title: String
  @State private var allDay: Bool
  @State private var start: Date
  @State private var end: Date
  @State private var location: String
  @State private var notes: String
  @State private var links: VisorEvent.Links
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var linking = false
  @State private var reminder: EventReminder?
  @State private var target: String

  init(
    event: VisorEvent?, day: Date, reminder: String?, calendars: CalendarList = CalendarList(),
    saved: @escaping () -> Void, close: @escaping () -> Void
  ) {
    self.event = event
    self.saved = saved
    self.close = close
    reminderDefault = reminder
    self.calendars = calendars
    _reminder = State(initialValue: event?.reminder.flatMap(EventReminder.init))
    _target = State(initialValue: calendars.newEvents ?? "pi")

    let calendar = Calendar.current
    let hour = calendar.nextDate(after: .now, matching: DateComponents(minute: 0), matchingPolicy: .nextTime) ?? .now
    let first =
      calendar.isDateInToday(day) ? hour : (calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day)
    let interval = event?.time.interval

    _title = State(initialValue: event?.title ?? "")
    _allDay = State(initialValue: event?.time.allDay ?? false)
    _start = State(initialValue: interval?.start ?? first)
    _end = State(initialValue: interval?.end ?? first.addingTimeInterval(3600))
    _location = State(initialValue: event?.location ?? "")
    _notes = State(initialValue: event?.body ?? "")
    _links = State(initialValue: event?.links ?? VisorEvent.Links())
  }

  var body: some View {
    #if os(macOS)
      VStack(spacing: 0) {
        DrawerHeader {
          EmptyView()
        } title: {
          Text(heading).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
        } actions: {
          Button("Save", action: save).buttonStyle(BoardButtonStyle(prominent: true))
            .keyboardShortcut(.defaultAction)
            .disabled(untitled)
        }

        form
      }
    #else
      NavigationStack {
        form
          .navigationTitle(heading)
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { close() } }
            ToolbarItem(placement: .barConfirm) {
              Button("Save", systemImage: "checkmark", action: save)
                .buttonStyle(.glassProminent)
                .disabled(untitled)
            }
          }
      }
      .sheet(isPresented: $linking) { linkPicker }
    #endif
  }

  private var heading: String { event == nil ? "New event" : "Edit event" }

  private var untitled: Bool { title.trimmingCharacters(in: .whitespaces).isEmpty }

  private var form: some View {
    Form {
      Section {
        TextField("Title", text: $title).font(.title3.weight(.medium))
        TextField("Location", text: $location)
      }
      .listRowBackground(Palette.panel)

      Section {
        Toggle("All day", isOn: $allDay.animation())
        DatePicker("Starts", selection: $start, displayedComponents: allDay ? .date : [.date, .hourAndMinute])
        DatePicker(
          "Ends", selection: $end, in: start..., displayedComponents: allDay ? .date : [.date, .hourAndMinute])
      }
      .listRowBackground(Palette.panel)

      Section {
        if event == nil, !calendars.writable.isEmpty {
          Picker("Calendar", selection: $target) {
            ForEach(calendars.writable, id: \.key) { Text($0.name).tag($0.key) }
          }
        }

        Picker("Remind me", selection: $reminder) {
          Text("Default (\(EventReminder.defaultLabel(allDay: allDay, fallback: reminderDefault).lowercased()))")
            .tag(EventReminder?.none)
          ForEach(EventReminder.allCases, id: \.self) { Text($0.label).tag(Optional($0)) }
        }
      }
      .listRowBackground(Palette.panel)

      Section("Notes") {
        #if os(macOS)
          TextField("Notes", text: $notes, prompt: Text("Add notes"), axis: .vertical).lineLimit(3...10)
            .labelsHidden()
            .multilineTextAlignment(.leading)
        #else
          TextField("Notes", text: $notes, axis: .vertical).lineLimit(3...10)
        #endif
      }
      .listRowBackground(Palette.panel)

      if google == nil {
        LinkedSection(items: linked, remove: { change($0, set: false) }, linking: $linking) { linkPicker }
      }
    }
    .formStyle(.grouped)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
  }

  private var linkPicker: some View {
    LinkPicker(offer: offer, client: app.client, rules: rules) { choice, set in
      change(choice, set: set)

      return true
    }
  }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  private var linked: [LinkChoice] {
    let conversations = app.dashboard?.conversations ?? []
    let todoRows = (links.todoIds ?? []).map { id in
      LinkChoice.todo(OwnerTodo.linked(todos, id).map(LinkTodo.init) ?? LinkTodo(id: id, title: id))
    }
    let chats = (links.conversationKeys ?? []).map { key in
      LinkChoice.chat(conversations.first { $0.key == key }.map(LinkChat.init) ?? LinkChat(key: key))
    }

    return todoRows + chats
  }

  private var offer: LinkOffer {
    LinkOffer(
      todos: OwnerTodo.linkable(todos, linked: []).map(LinkTodo.init),
      chats: (app.dashboard?.conversations ?? []).map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map(\.id)),
      full: LinkRules.full([.todo: (links.todoIds ?? []).count, .chat: (links.conversationKeys ?? []).count]))
  }

  private func change(_ choice: LinkChoice, set: Bool) {
    switch choice {
    case .todo(let todo):
      // A repeating todo is linked by any of its occurrences, so taking it off takes off every one.
      let kept = (links.todoIds ?? []).filter { seriesID($0) != seriesID(todo.id) }

      links.todoIds = set ? kept + [todo.id] : kept
    case .chat(let chat): links.conversationKeys = TodoLinks.with(links.conversationKeys ?? [], chat.key, set: set)
    default: break
    }
  }

  private func seriesID(_ id: String) -> String { todos.first { $0.id == id }?.seriesID ?? id }

  private var google: String? {
    event == nil ? calendars.writable.first { $0.key == target }?.googleID : nil
  }

  private func save() {
    let body = VisorEvent.edit(
      event, title: title, notes: notes, location: location, allDay: allDay, start: start, end: end, links: links,
      reminder: reminder)
    let google = google

    app.perform("Couldn't save the event") {
      if let google { try await $0.addGoogleEvent(calendar: google, body) } else { try await $0.save(event, body) }

      saved()
    }

    close()
  }
}
