import SwiftUI
import VisorKit

#if canImport(UIKit)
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
#endif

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
      if await app.delete(visor) { deleted() }
    }
  }
}

#if canImport(UIKit)
  struct EventEditor: View {
    @Environment(AppModel.self) private var app
    @State private var draft: EventDraft
    let reminder: String?
    let saved: () -> Void
    let close: () -> Void

    init(
      event: VisorEvent?, day: Date, reminder: String?, calendar: String? = nil,
      saved: @escaping () -> Void, close: @escaping () -> Void
    ) {
      _draft = State(initialValue: EventDraft(event: event, day: day, calendar: calendar))
      self.reminder = reminder
      self.saved = saved
      self.close = close
    }

    var body: some View {
      NavigationStack {
        form
          .navigationTitle(draft.heading)
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .barClose) {
              DiscardButton(changed: draft.changed) { Label("Close", systemImage: "xmark") }.disabled(draft.saving)
            }
            ToolbarItem(placement: .barConfirm) {
              Button("Save", systemImage: "checkmark", action: save)
                .glassButton(prominent: true)
                .disabled(!draft.savable)
            }
          }
      }
      .interactiveDismissDisabled(draft.saving || draft.changed)
      .sheet(isPresented: $draft.linking) { EventLinkPicker(draft: draft) }
    }

    private var form: some View {
      Form {
        Section {
          TextField("Title", text: $draft.title).font(.title3.weight(.medium))
          TextField("Location", text: $draft.location)
        }
        .listRowBackground(Palette.panel)

        Section {
          Toggle("All day", isOn: $draft.times.allDay.animation())
          DatePicker(draft.startLabel, selection: $draft.times.start, displayedComponents: components)
          DatePicker(draft.endLabel, selection: $draft.times.end, displayedComponents: components)
        } footer: {
          if let problem = draft.times.problem { Text(problem).foregroundStyle(Palette.red) }
        }
        .listRowBackground(Palette.panel)

        Section {
          let calendars = draft.calendars(app)

          if !calendars.isEmpty {
            Picker("Calendar", selection: $draft.target) {
              ForEach(calendars, id: \.key) { Text($0.name).tag($0.key) }
            }
          }

          Picker("Remind me", selection: $draft.reminder) {
            ForEach(draft.reminderChoices(fallback: reminder), id: \.value) { Text($0.name).tag($0.value) }
          }
        }
        .listRowBackground(Palette.panel)

        Section("Notes") {
          TextField("Notes", text: $draft.notes, axis: .vertical).lineLimit(3...10)
        }
        .listRowBackground(Palette.panel)

        if draft.linkable(app) {
          LinkedSection(
            items: draft.linked(app), remove: { draft.link($0, set: false, in: app) }, linking: $draft.linking)
        }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .scrollEdgeFades()
      .disabled(draft.saving)
    }

    private var components: DatePickerComponents { draft.times.allDay ? .date : [.date, .hourAndMinute] }

    private func save() {
      Task {
        guard await draft.save(app) else { return }

        saved()
        close()
      }
    }
  }
#endif
