import SwiftUI
import VisorKit

/// An event's details: when and where, its notes, the conversations it links, and for one of
/// Visor's own, Edit and Delete.
struct EventSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @Environment(\.openURL) private var openURL
  let event: Occurrence
  let changed: () -> Void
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
                dismiss()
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
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Event")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }

        if case .visor = event.source {
          ToolbarItem(placement: .topBarTrailing) { Button("Edit") { editing = true } }
        }
      }
      .sheet(isPresented: $editing) {
        if case .visor(let visor) = event.source {
          EventEditor(event: visor, day: event.start) {
            changed()
            dismiss()
          }
          .failureAlert()
        }
      }
      .confirmationDialog("Delete this event?", isPresented: $deleting, titleVisibility: .visible) {
        Button("Delete", role: .destructive) {
          if case .visor(let visor) = event.source {
            app.perform("Couldn't delete the event") {
              try await $0.send("/api/calendar/\(visor.id)/delete", ["revision": visor.revision])
              changed()
            }
          }

          dismiss()
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private var when: String {
    if event.allDay {
      let last = Calendar.current.date(byAdding: .day, value: -1, to: event.end) ?? event.end

      return Calendar.current.isDate(event.start, inSameDayAs: last)
        ? event.start.formatted(.dateTime.weekday(.wide).month().day()) + ", all day"
        : "\(event.start.formatted(.dateTime.month().day())) to \(last.formatted(.dateTime.month().day()))"
    }

    return
      "\(event.start.formatted(.dateTime.weekday(.abbreviated).month().day().hour().minute())) to \(event.end.formatted(date: .omitted, time: .shortened))"
  }
}

/// A new event in Visor's calendar, or a change to one: title, when, where and notes.
struct EventEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let event: VisorEvent?
  let saved: () -> Void
  @State private var title: String
  @State private var allDay: Bool
  @State private var start: Date
  @State private var end: Date
  @State private var location: String
  @State private var notes: String

  init(event: VisorEvent?, day: Date, saved: @escaping () -> Void) {
    self.event = event
    self.saved = saved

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
  }

  var body: some View {
    NavigationStack {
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

        Section("Notes") {
          TextField("Notes", text: $notes, axis: .vertical).lineLimit(3...10)
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle(event == nil ? "New event" : "Edit event")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Save", systemImage: "checkmark", action: save)
            .buttonStyle(.glassProminent)
            .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
    }
    .presentationDetents([.large])
  }

  private func save() {
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespaces)), "body": .string(notes), "time": time,
    ]

    if !location.isEmpty { body["location"] = .string(location) }

    if let links = event?.links, let keys = links.conversationKeys {
      body["links"] = .object(["conversationKeys": .array(keys.map(JSONValue.string))])
    }

    if let event { body["revision"] = .number(Double(event.revision)) }

    let path = event.map { "/api/calendar/\($0.id)/edit" } ?? "/api/calendar"

    app.perform("Couldn't save the event") {
      try await $0.send(path, body)
      saved()
    }

    dismiss()
  }

  private var time: JSONValue {
    if allDay {
      let calendar = Calendar.current
      let first = calendar.startOfDay(for: start)
      let last = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: max(end, start))) ?? first

      return .object([
        "kind": .string("all-day"), "startDate": .string(CalendarSources.day(first)),
        "endDate": .string(CalendarSources.day(last)),
      ])
    }

    return .object([
      "kind": .string("timed"), "start": .string(ISO8601.string(start)),
      "end": .string(ISO8601.string(max(end, start.addingTimeInterval(300)))),
      "timeZone": .string(TimeZone.current.identifier),
    ])
  }
}
