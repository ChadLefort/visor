import SwiftUI
import VisorKit

struct MacEventEditor: View {
  @Environment(AppModel.self) private var app
  let event: VisorEvent?
  let reminderDefault: String?
  let calendars: CalendarList
  let saved: () -> Void
  let deleted: () -> Void
  let close: () -> Void
  @State private var title: String
  @State private var allDay: Bool
  @State private var start: Date
  @State private var end: Date
  @State private var location: String
  @State private var notes: String
  @State private var links: VisorEvent.Links
  @State private var linking = false
  @State private var reminder: EventReminder?
  @State private var target: String
  @State private var saving = false
  @State private var confirmingDelete = false

  init(
    event: VisorEvent?, day: Date, reminder: String?, calendars: CalendarList = CalendarList(),
    saved: @escaping () -> Void, deleted: (() -> Void)? = nil, close: @escaping () -> Void
  ) {
    self.event = event
    self.saved = saved
    self.deleted =
      deleted ?? {
        saved()
        close()
      }
    self.close = close
    reminderDefault = reminder
    self.calendars = calendars
    _reminder = State(initialValue: event?.reminder.flatMap(EventReminder.init))
    _target = State(initialValue: calendars.newEvents ?? "pi")

    let calendar = Calendar.current
    let hour = calendar.nextDate(after: .now, matching: DateComponents(minute: 0), matchingPolicy: .nextTime) ?? .now
    let first =
      calendar.isDateInToday(day) ? hour : (calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day)
    let isAllDay = event?.time.allDay ?? false
    let interval = event?.time.interval
    let initialStart = interval?.start ?? first
    let initialEnd: Date

    if let interval {
      if isAllDay {
        let inclusive = calendar.date(byAdding: .day, value: -1, to: interval.end) ?? interval.start
        initialEnd = max(inclusive, interval.start)
      } else {
        initialEnd = interval.end
      }
    } else {
      initialEnd = first.addingTimeInterval(3600)
    }

    _title = State(initialValue: event?.title ?? "")
    _allDay = State(initialValue: isAllDay)
    _start = State(initialValue: initialStart)
    _end = State(initialValue: initialEnd)
    _location = State(initialValue: event?.location ?? "")
    _notes = State(initialValue: event?.body ?? "")
    _links = State(initialValue: event?.links ?? VisorEvent.Links())
  }

  var body: some View {
    VStack(spacing: 0) {
      DrawerHeader {
        EmptyView()
      } title: {
        Text(heading)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
      } actions: {
        EmptyView()
      }

      form
        .frame(maxHeight: .infinity, alignment: .top)

      DrawerFooter {
        if let event {
          Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
            .disabled(saving)
            .confirmationDialog("Delete this event?", isPresented: $confirmingDelete, titleVisibility: .visible) {
              Button("Delete", role: .destructive) { delete(event) }
            }
        }

        Spacer(minLength: 0)

        Button("Cancel", role: .cancel, action: close)
          .disabled(saving)

        Button("Save", action: save)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(!canSave || saving)
      }
    }
  }

  private var heading: String { event == nil ? "New event" : "Edit event" }

  private var untitled: Bool { title.trimmingCharacters(in: .whitespaces).isEmpty }

  private var dateProblem: String? {
    let calendar = Calendar.current
    let invalid =
      allDay
      ? calendar.startOfDay(for: end) < calendar.startOfDay(for: start)
      : end <= start

    return invalid ? "Ends before it starts." : nil
  }

  private var canSave: Bool { !untitled && dateProblem == nil }

  private var form: some View {
    Form {
      Section {
        HStack(spacing: Space.sm) {
          Text("Title")
            .frame(width: 64, alignment: .leading)

          TextField("Title", text: $title, prompt: Text("What's happening?"))
            .labelsHidden()
            .multilineTextAlignment(.leading)
            .boardField()
        }

        HStack(spacing: Space.sm) {
          Text("Location")
            .frame(width: 64, alignment: .leading)

          TextField("Location", text: $location, prompt: Text("A room, an address or a link"))
            .labelsHidden()
            .multilineTextAlignment(.leading)
            .boardField()
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        LabeledContent("All day") {
          Toggle("All day", isOn: allDayBinding)
            .labelsHidden()
            .toggleStyle(BoardSwitchStyle())
        }

        EventDateRow(label: allDay ? "First day" : "Starts", date: startBinding, allDay: allDay)
        EventDateRow(label: allDay ? "Last day" : "Ends", date: $end, allDay: allDay)
      } footer: {
        if let dateProblem {
          Text(dateProblem).foregroundStyle(Palette.red)
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        if event == nil, !calendars.writable.isEmpty {
          HStack(spacing: Space.sm) {
            Text("Calendar")
            Spacer(minLength: 0)
            BoardPicker(
              title: "Calendar", selection: $target,
              choices: calendars.writable.map { ($0.key, $0.name) })
          }
        }

        HStack(spacing: Space.sm) {
          Text("Remind me")
          Spacer(minLength: 0)
          BoardPicker(title: "Remind me", selection: $reminder, choices: reminderChoices)
        }
      }
      .listRowBackground(Palette.panel)

      Section("Notes") {
        TextEditor(text: $notes)
          .boardEditor("Add notes", empty: notes.isEmpty)
          .frame(minHeight: 110, maxHeight: 220)
      }
      .listRowBackground(Palette.panel)

      if google == nil {
        Section("Links") {
          ForEach(linked) { item in
            HStack {
              LinkRow(choice: item, linked: false)

              Button("Remove \(item.name)", systemImage: "xmark.circle.fill") { change(item, set: false) }
                .labelStyle(.iconOnly)
                .buttonStyle(.plain)
                .foregroundStyle(Palette.dim)
                .hint("Remove \(item.name)")
            }
          }

          Button("Add link", systemImage: "plus") { linking = true }
            .buttonStyle(BoardButtonStyle())
            .anchoredPopover(isPresented: $linking, arrowEdge: .trailing) { linkPicker }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .formStyle(.grouped)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .disabled(saving)
  }

  private var allDayBinding: Binding<Bool> {
    Binding(
      get: { allDay },
      set: { next in
        guard next != allDay else { return }

        let calendar = Calendar.current

        if next {
          start = calendar.startOfDay(for: start)
          end = max(calendar.startOfDay(for: end), start)
        } else {
          start = calendar.date(bySettingHour: 9, minute: 0, second: 0, of: start) ?? start
          end = calendar.date(bySettingHour: 10, minute: 0, second: 0, of: end) ?? start.addingTimeInterval(3600)
          if end <= start { end = start.addingTimeInterval(3600) }
        }

        withAnimation(DeskMotion.enter) { allDay = next }
      }
    )
  }

  private var startBinding: Binding<Date> {
    Binding(
      get: { start },
      set: { next in
        let calendar = Calendar.current

        if allDay {
          let span = max(
            calendar.dateComponents([.day], from: calendar.startOfDay(for: start), to: calendar.startOfDay(for: end))
              .day ?? 0,
            0)

          start = calendar.startOfDay(for: next)
          end = calendar.date(byAdding: .day, value: span, to: start) ?? start
        } else {
          let span = max(end.timeIntervalSince(start), 0)

          start = next
          end = next.addingTimeInterval(span)
        }
      }
    )
  }

  private var reminderChoices: [(value: EventReminder?, name: String)] {
    let fallback = EventReminder.defaultLabel(allDay: allDay, fallback: reminderDefault).lowercased()

    return [(nil, "Default (\(fallback))")] + EventReminder.allCases.map { (Optional($0), $0.label) }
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
    let urls = (links.urls ?? []).map(LinkChoice.url)

    return todoRows + chats + urls
  }

  private var offer: LinkOffer {
    LinkOffer(
      web: true,
      todos: OwnerTodo.linkable(todos, linked: []).map(LinkTodo.init),
      chats: (app.dashboard?.conversations ?? []).map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map(\.id)),
      full: LinkRules.full([
        .todo: (links.todoIds ?? []).count,
        .chat: (links.conversationKeys ?? []).count,
        .url: (links.urls ?? []).count,
      ]))
  }

  private func change(_ choice: LinkChoice, set: Bool) {
    switch choice {
    case .todo(let todo):
      let kept = (links.todoIds ?? []).filter { seriesID($0) != seriesID(todo.id) }

      links.todoIds = set ? kept + [todo.id] : kept
    case .chat(let chat): links.conversationKeys = TodoLinks.with(links.conversationKeys ?? [], chat.key, set: set)
    case .url(let url): links.urls = TodoLinks.with(links.urls ?? [], url, set: set)
    default: break
    }
  }

  private func seriesID(_ id: String) -> String { todos.first { $0.id == id }?.seriesID ?? id }

  private var google: String? {
    event == nil ? calendars.writable.first { $0.key == target }?.googleID : nil
  }

  private func save() {
    guard canSave, !saving else { return }

    let body = VisorEvent.edit(
      event, title: title, notes: notes, location: location, allDay: allDay, start: start, end: end, links: links,
      reminder: reminder)
    let google = google
    let existing = event

    saving = true

    Task {
      defer { saving = false }

      let outcome: Void? = await app.attempt("Couldn't save the event") {
        if let google { try await $0.addGoogleEvent(calendar: google, body) } else { try await $0.save(existing, body) }
      }

      guard outcome != nil else { return }

      saved()
      close()
    }
  }

  private func delete(_ event: VisorEvent) {
    guard !saving else { return }

    saving = true

    Task {
      defer { saving = false }

      guard await app.attempt("Couldn't delete the event", { try await $0.delete(event) }) != nil else { return }

      deleted()
    }
  }
}

private struct EventDateRow: View {
  let label: String
  @Binding var date: Date
  let allDay: Bool
  @State private var picking = false

  var body: some View {
    LabeledContent(label) {
      HStack(spacing: Space.xs) {
        DatePicker(label, selection: $date, displayedComponents: allDay ? .date : [.date, .hourAndMinute])
          .datePickerStyle(.stepperField)
          .labelsHidden()

        Button("Choose \(label.lowercased()) date", systemImage: "calendar") {
          picking.toggle()
        }
        .labelStyle(.iconOnly)
        .buttonStyle(QuietButtonStyle(selected: picking))
        .hint("Choose \(label.lowercased()) date")
        .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) {
          PopoverPanel(width: 280) {
            PopoverHeading(label)
            DatePicker(label, selection: calendarBinding, displayedComponents: .date)
              .datePickerStyle(.graphical)
              .labelsHidden()
              .frame(maxWidth: .infinity)
              .padding(.bottom, Space.xs)
          }
        }
      }
    }
  }

  private var calendarBinding: Binding<Date> {
    Binding(
      get: { date },
      set: { picked in
        let calendar = Calendar.current

        if allDay {
          date = calendar.startOfDay(for: picked)
        } else {
          let day = calendar.dateComponents([.year, .month, .day], from: picked)
          let time = calendar.dateComponents([.hour, .minute, .second], from: date)
          var merged = DateComponents()

          merged.year = day.year
          merged.month = day.month
          merged.day = day.day
          merged.hour = time.hour
          merged.minute = time.minute
          merged.second = time.second
          date = calendar.date(from: merged) ?? picked
        }
      }
    )
  }
}
