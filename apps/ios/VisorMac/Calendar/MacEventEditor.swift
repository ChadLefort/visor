import SwiftUI
import VisorKit

struct MacEventEditor: View {
  @Environment(AppModel.self) private var app
  @State private var draft: EventDraft
  @State private var confirmingDelete = false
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
    VStack(spacing: 0) {
      DrawerHeader {
        EmptyView()
      } title: {
        Text(draft.heading)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
      } actions: {
        EmptyView()
      }

      form
        .frame(maxHeight: .infinity, alignment: .top)

      DrawerFooter {
        if draft.event != nil {
          Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
            .disabled(draft.saving)
            .confirmationDialog("Delete this event?", isPresented: $confirmingDelete, titleVisibility: .visible) {
              Button("Delete", role: .destructive) { finish(draft.delete) }
            }
        }

        Spacer(minLength: 0)

        Button("Cancel", role: .cancel, action: close)
          .disabled(draft.saving)

        Button("Save") { finish(draft.save) }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(!draft.savable)
      }
    }
  }

  private func finish(_ change: @escaping (AppModel) async -> Bool) {
    Task {
      guard await change(app) else { return }

      saved()
      close()
    }
  }

  private var form: some View {
    Form {
      Section {
        HStack(spacing: Space.sm) {
          Text("Title")
            .frame(width: 64, alignment: .leading)

          TextField("Title", text: $draft.title, prompt: Text("What's happening?"))
            .labelsHidden()
            .multilineTextAlignment(.leading)
            .boardField()
        }

        HStack(spacing: Space.sm) {
          Text("Location")
            .frame(width: 64, alignment: .leading)

          TextField("Location", text: $draft.location, prompt: Text("A room, an address or a link"))
            .labelsHidden()
            .multilineTextAlignment(.leading)
            .boardField()
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        LabeledContent("All day") {
          Toggle("All day", isOn: $draft.times.allDay.animation(DeskMotion.enter))
            .labelsHidden()
            .toggleStyle(BoardSwitchStyle())
        }

        EventDateRow(label: draft.startLabel, date: $draft.times.start, allDay: draft.times.allDay)
        EventDateRow(label: draft.endLabel, date: $draft.times.end, allDay: draft.times.allDay)
      } footer: {
        if let problem = draft.times.problem {
          Text(problem).foregroundStyle(Palette.red)
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        let calendars = draft.calendars(app)

        if !calendars.isEmpty {
          HStack(spacing: Space.sm) {
            Text("Calendar")
            Spacer(minLength: 0)
            BoardPicker(
              title: "Calendar", selection: $draft.target,
              choices: calendars.map { ($0.key, $0.name) })
          }
        }

        HStack(spacing: Space.sm) {
          Text("Remind me")
          Spacer(minLength: 0)
          BoardPicker(
            title: "Remind me", selection: $draft.reminder, choices: draft.reminderChoices(fallback: reminder))
        }
      }
      .listRowBackground(Palette.panel)

      Section("Notes") {
        TextEditor(text: $draft.notes)
          .boardEditor("Add notes", empty: draft.notes.isEmpty)
          .frame(minHeight: 110, maxHeight: 220)
      }
      .listRowBackground(Palette.panel)

      if draft.linkable(app) {
        Section("Links") {
          ForEach(draft.linked(app)) { item in
            HStack {
              LinkRow(choice: item, linked: false)

              Button("Remove \(item.name)", systemImage: "xmark.circle.fill") { draft.link(item, set: false, in: app) }
                .labelStyle(.iconOnly)
                .buttonStyle(.plain)
                .foregroundStyle(Palette.dim)
                .hint("Remove \(item.name)")
            }
          }

          Button("Add link", systemImage: "plus") { draft.linking = true }
            .buttonStyle(BoardButtonStyle())
            .anchoredPopover(isPresented: $draft.linking, arrowEdge: .trailing) { EventLinkPicker(draft: draft) }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .formStyle(.grouped)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .disabled(draft.saving)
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
