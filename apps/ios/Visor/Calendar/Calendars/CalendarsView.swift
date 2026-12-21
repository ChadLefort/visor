import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- two ways to hide a calendar
/// Hides calendars for every device through the server. The Calendar page's filter menu hides them on this
/// iPhone only.
struct CalendarsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var list = Resource<CalendarList>()
  @State private var styling: CalendarInfo?

  var body: some View {
    CardList {
      if let calendars = list.value {
        ForEach(calendars.errors ?? [], id: \.self) { error in
          Text(error).font(.footnote).foregroundStyle(Palette.red).cardHeader()
        }

        newEvents(calendars)

        ForEach(calendars.groups) { group in card(group) }

        Text("Hidden calendars also skip Needs you and reminders.").cardFooter()
      }
    }
    .overlay { ResourceStatus(resource: list, failure: "Couldn't load") }
    .pageTitle("Calendars")
    .task { await refresh() }
    .ringRefreshable { await refresh() }
    .sheet(item: $styling) { calendar in
      CalendarStyleSheet(calendar: calendar, style: style(for: calendar)) { next in
        Task { await setStyle(calendar.key, style: next) }
      }
    }
  }

  private var hidden: [String] { store.value(.hiddenCalendars)?.array?.compactMap(\.string) ?? [] }

  private var styles: [String: JSONValue] { store.value(.calendarStyles)?.object ?? [:] }

  private func style(for calendar: CalendarInfo) -> CalendarInfo.Style? {
    if let saved = styles[calendar.key]?.object {
      return CalendarInfo.Style(color: saved["color"]?.string, icon: saved["icon"]?.string)
    }

    return calendar.style
  }

  private var unread: Bool { store.snapshot == nil }

  private func load() async {
    await list.load(app.client) { _ in try await app.queries.fetch(CalendarService.calendars) }
  }

  private func refresh() async {
    async let settings: Void = store.load(app.queries)
    async let calendars: Void = load()

    _ = await (settings, calendars)
  }

  @ViewBuilder
  private func newEvents(_ calendars: CalendarList) -> some View {
    let choices = calendars.newEventChoices(hidden: Set(hidden))

    SwipeCard(inset: 16) {
      LabeledContent("New events go to") {
        Picker(
          "New events go to",
          selection: Binding(
            get: { calendars.newEvents ?? "pi" },
            set: { key in Task { await choose(key) } }
          )
        ) {
          ForEach(choices, id: \.key) { Text($0.name).tag($0.key) }
        }
        .labelsHidden()
        .accessibilityIdentifier("new-event-calendar")
      }
      .disabled(unread || choices.count < 2)
      .cardRowSurface()
    }

  }

  @ViewBuilder
  private func card(_ group: CalendarGroup) -> some View {
    let source = group.source
    let sourceOff = source.hideable && hidden.contains(source.id)

    if source.hideable {
      HStack(spacing: 8) {
        sourceMark(source.id)
        Text(source.name)
      }
      .cardTitle()
    }

    SwipeCard(inset: 16) {
      if source.hideable {
        Toggle("Show \(source.name) calendars", isOn: shows(source.id)).disabled(unread).cardRowSurface()
      }

      ForEach(group.calendars, id: \.key) { calendar in
        HStack(spacing: 10) {
          if source.styled {
            let current = style(for: calendar)
            let tint = CalendarTint.of(key: calendar.key, color: calendar.color, style: current)
            let icon = current?.mark ?? calendar.defaultIcon
            let color = Palette.calendar(tint)

            Button {
              styling = calendar
            } label: {
              HStack(spacing: 6) {
                Circle().fill(color).frame(width: 14, height: 14)
                Image(systemName: icon.symbol).font(.subheadline.weight(.medium)).foregroundStyle(color)
              }
              .padding(.horizontal, 8)
              .padding(.vertical, 6)
              .background(Palette.panelDark, in: .capsule)
            }
            .buttonStyle(.plain)
            .disabled(unread || sourceOff)
            .accessibilityLabel("Color and icon for \(calendar.name)")
          }

          Toggle(isOn: shows(calendar.key)) {
            VStack(alignment: .leading, spacing: 2) {
              Text(calendar.name)

              if source.writes == "some" {
                Text(calendar.writable == true ? "Visor can add events" : "Read-only")
                  .font(.footnote).foregroundStyle(Palette.muted)
              }
            }
          }
          .disabled(unread || sourceOff)
        }
        .cardRowSurface()
      }
    }
  }

  @ViewBuilder
  private func sourceMark(_ id: String) -> some View {
    switch id {
    case "pi": MascotMark().frame(width: 18, height: 18)
    case "home-assistant": Image("Brand-HomeAssistant").resizable().scaledToFit().frame(width: 18, height: 18)
    case "google": Image("Brand-Google").resizable().scaledToFit().frame(width: 18, height: 18)
    default: EmptyView()
    }
  }

  private func shows(_ key: String) -> Binding<Bool> {
    Binding(
      get: { !hidden.contains(key) },
      set: { on in Task { await hide(CalendarList.hidden(hidden, key: key, shown: on)) } }
    )
  }

  private func hide(_ keys: [String]) async {
    await store.save(
      app.queries, now: keys.isEmpty ? [:] : [.hiddenCalendars: .array(keys.map(JSONValue.string))],
      remove: keys.isEmpty ? [.hiddenCalendars] : [])
    await load()
  }

  private func choose(_ key: String) async {
    await store.save(
      app.queries, now: key == "pi" ? [:] : [.newEventCalendar: .string(key)],
      remove: key == "pi" ? [.newEventCalendar] : [])
    await load()
  }

  private func setStyle(_ key: String, style: CalendarInfo.Style) async {
    let next = CalendarList.styles(styles, key: key, style: style)

    await store.save(
      app.queries, now: next.map { [.calendarStyles: .object($0)] } ?? [:],
      remove: next == nil ? [.calendarStyles] : [])
    await load()
  }
}

extension CalendarInfo: @retroactive Identifiable {
  public var id: String { key }
}

private struct CalendarStyleSheet: View {
  @Environment(\.dismiss) private var dismiss
  let calendar: CalendarInfo
  @State private var chosenColor: String?
  @State private var chosenIcon: CalendarIcon?
  let onSave: (CalendarInfo.Style) -> Void

  init(calendar: CalendarInfo, style: CalendarInfo.Style?, onSave: @escaping (CalendarInfo.Style) -> Void) {
    self.calendar = calendar
    _chosenColor = State(initialValue: style?.color)
    _chosenIcon = State(initialValue: style?.mark)
    self.onSave = onSave
  }

  private var lookTint: CalendarTint {
    CalendarTint.of(
      key: calendar.key, color: calendar.color,
      style: CalendarInfo.Style(color: chosenColor, icon: chosenIcon?.rawValue))
  }

  private var lookColor: Color { Palette.calendar(lookTint) }

  var body: some View {
    NavigationStack {
      Form {
        Section("Color") {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 42), spacing: 12)], spacing: 12) {
            colorOption(nil, tint: calendar.defaultTint, label: "Default")
            ForEach(CalendarTint.allColors, id: \.self) { name in
              colorOption(name, tint: .named(name), label: name.capitalized)
            }
          }
          .padding(.vertical, 6)
        }
        .listRowBackground(Palette.panel)

        Section("Icon") {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 56), spacing: 10)], spacing: 10) {
            iconOption(nil, icon: calendar.defaultIcon, label: "Default")
            ForEach(CalendarIcon.allCases, id: \.self) { icon in
              iconOption(icon, icon: icon, label: icon.label)
            }
          }
          .padding(.vertical, 6)
        }
        .listRowBackground(Palette.panel)
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .navigationTitle(calendar.name)
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save", systemImage: "checkmark") {
            onSave(CalendarInfo.Style(color: chosenColor, icon: chosenIcon?.rawValue))
            dismiss()
          }
        }
      }
    }
    .drawer()
  }

  private func colorOption(_ name: String?, tint: CalendarTint, label: String) -> some View {
    let selected = chosenColor == name

    return Button {
      chosenColor = name
    } label: {
      Circle()
        .fill(Palette.calendar(tint))
        .frame(width: 32, height: 32)
        .overlay {
          if selected {
            Image(systemName: "checkmark").font(.caption.weight(.bold)).foregroundStyle(Palette.bg)
          }
        }
        .padding(3)
        .overlay { Circle().strokeBorder(selected ? Palette.text : .clear, lineWidth: 2) }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }

  private func iconOption(_ tag: CalendarIcon?, icon: CalendarIcon, label: String) -> some View {
    let selected = chosenIcon == tag

    return Button {
      chosenIcon = tag
    } label: {
      VStack(spacing: 4) {
        Image(systemName: icon.symbol).font(.title3).foregroundStyle(lookColor)
        Text(label).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1)
      }
      .frame(maxWidth: .infinity)
      .padding(.vertical, 8)
      .background(selected ? Palette.accentSoft : Palette.panelDark, in: .rect(cornerRadius: 10))
    }
    .buttonStyle(.plain)
  }
}
