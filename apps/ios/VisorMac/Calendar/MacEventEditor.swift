import SwiftUI
import VisorKit

struct MacEventEditor: View {
  private enum Field { case title, location, notes }

  @Environment(AppModel.self) private var app
  @State private var draft: EventDraft
  @State private var confirmingDelete = false
  @State private var notesWidth: CGFloat = 0
  @FocusState private var focus: Field?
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
      EventPanelHeader(tint: tint) {
        TextField("Title", text: $draft.title, prompt: Text("What's happening?"), axis: .vertical)
          .textFieldStyle(.plain)
          .lineLimit(1...3)
          .focused($focus, equals: .title)
          .openField(focused: focus == .title)
      }

      EventPanelRows {
        EventPanelRow("clock") { times }

        EventPanelRow("mappin.and.ellipse") {
          TextField("Location", text: $draft.location, prompt: Text("A room, an address or a link"))
            .textFieldStyle(.plain)
            .focused($focus, equals: .location)
            .openField(focused: focus == .location)
        }

        EventPanelRow("bell") {
          labeled("Remind me") {
            BoardPicker(
              title: "Remind me", selection: $draft.reminder, choices: draft.reminderChoices(fallback: reminder))
          }
        }

        if calendars.count > 1 {
          EventPanelRow("calendar") {
            labeled("Calendar") {
              BoardPicker(
                title: "Calendar", selection: $draft.target, choices: calendars.map { ($0.key, $0.name) })
            }
          }
        }

        EventPanelRow("text.alignleft") { notes }

        if draft.linkable(app) {
          EventPanelRow("link") { links }
        }
      }

      DrawerFooter { actions }
    }
    .disabled(draft.saving)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(draft.heading)
    .onAppear { if draft.event == nil { focus = .title } }
  }

  private var calendars: [CalendarInfo] { draft.calendars(app) }

  private var tint: Color {
    let google = calendars.first { $0.key == draft.target && $0.googleID != nil }

    return Palette.calendar(google?.resolvedTint ?? .visorEvent)
  }

  private var times: some View {
    VStack(spacing: Space.xs) {
      labeled("All day") {
        Toggle("All day", isOn: $draft.times.allDay.animation(DeskMotion.enter))
          .labelsHidden()
          .toggleStyle(BoardSwitchStyle())
      }

      date(draft.startLabel, $draft.times.start)
      date(draft.endLabel, $draft.times.end)

      if let problem = draft.times.problem {
        Text(problem)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.red)
          .frame(maxWidth: .infinity, alignment: .trailing)
      }
    }
  }

  private func date(_ label: String, _ date: Binding<Date>) -> some View {
    labeled(label) {
      DatePicker(
        label, selection: date, displayedComponents: draft.times.allDay ? .date : [.date, .hourAndMinute]
      )
      .datePickerStyle(.compact)
      .labelsHidden()
      .fixedSize()
      .padding(.trailing, Space.xxs)
    }
  }

  private func labeled(_ label: String, @ViewBuilder control: () -> some View) -> some View {
    HStack(spacing: Space.sm) {
      Text(label)
      Spacer(minLength: 0)
      control()
    }
  }

  private var notes: some View {
    let height = MarkdownLook.textHeight(draft.notes, width: notesWidth, size: 14)

    return TextEditor(text: $draft.notes)
      .lineSpacing(MarkdownLook.lineSpacing)
      .scrollContentBackground(.hidden)
      .frame(height: min(max(height, 48), 220))
      .padding(.horizontal, -FieldLook.lineInset)
      .overlay(alignment: .topLeading) {
        if draft.notes.isEmpty {
          Text("Add notes")
            .foregroundStyle(FieldLook.placeholder)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
      }
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        notesWidth = $0
      }
      .focused($focus, equals: .notes)
      .openField(focused: focus == .notes, multiline: true)
      .alignmentGuide(.firstTextBaseline) { $0[.top] + Space.xxs + NSFont.systemFont(ofSize: 14).ascender }
      .accessibilityLabel("Notes")
  }

  private var links: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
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

      Button("Add link", systemImage: "plus") { draft.linking.toggle() }
        .buttonStyle(BoardButtonStyle())
        .anchoredPopover(isPresented: $draft.linking, arrowEdge: .leading) { EventLinkPicker(draft: draft) }
    }
  }

  @ViewBuilder private var actions: some View {
    if draft.event != nil {
      Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
        .confirmationDialog("Delete this event?", isPresented: $confirmingDelete, titleVisibility: .visible) {
          Button("Delete", role: .destructive) { finish(draft.delete) }
        }
    }

    Spacer(minLength: 0)

    Button("Cancel", role: .cancel, action: close)

    Button("Save") { finish(draft.save) }
      .buttonStyle(BoardButtonStyle(prominent: true))
      .keyboardShortcut(.defaultAction)
      .disabled(!draft.savable)
  }

  private func finish(_ change: @escaping (AppModel) async -> Bool) {
    Task {
      guard await change(app) else { return }

      saved()
      close()
    }
  }
}
