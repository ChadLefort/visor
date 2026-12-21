import SwiftUI
import VisorKit

struct CalendarsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var list = Resource<CalendarList>()

  var body: some View {
    SettingsList {
      if let calendars = list.value {
        newEvents(calendars)

        ForEach(calendars.groups) { group in section(group) }
      } else if let problem = list.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(label: "Loading the calendars", rows: [1, 1, 5])
      }
    }
    .task {
      async let settings: Void = store.load(app.queries)
      async let calendars: Void = load()

      _ = await (settings, calendars)
    }
  }

  private var hidden: [String] { store.value(.hiddenCalendars)?.array?.compactMap(\.string) ?? [] }

  private var styles: [String: JSONValue] { store.value(.calendarStyles)?.object ?? [:] }

  private var unread: Bool { store.snapshot == nil }

  private func load() async {
    await list.load(app.client) { _ in try await app.queries.fetch(CalendarService.calendars) }
  }

  private func style(for calendar: CalendarInfo) -> CalendarInfo.Style? {
    if let saved = styles[calendar.key]?.object {
      return CalendarInfo.Style(color: saved["color"]?.string, icon: saved["icon"]?.string)
    }

    return calendar.style
  }

  private func newEvents(_ calendars: CalendarList) -> some View {
    let choices = calendars.newEventChoices(hidden: Set(hidden))

    return Section {
      LabeledContent("New events go to") {
        BoardPicker(
          title: "New events go to",
          selection: Binding<String>(get: { calendars.newEvents ?? "pi" }, set: { key in Task { await choose(key) } }),
          choices: choices.map { ($0.key, $0.name) }
        )
        .disabled(unread || choices.count < 2)
      }
    } header: {
      Text("New events")
    } footer: {
      VStack(alignment: .leading, spacing: Space.xxs) {
        ForEach(calendars.errors ?? [], id: \.self) { Text($0).foregroundStyle(Palette.red) }
        Text("Hidden calendars also skip Needs you and reminders, on every device.")
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func section(_ group: CalendarGroup) -> some View {
    let source = group.source
    let sourceOff = source.hideable && hidden.contains(source.id)

    return Section {
      if source.hideable { Toggle("Show \(source.name) calendars", isOn: shows(source.id)).disabled(unread) }

      ForEach(group.calendars, id: \.key) { calendar in
        HStack(spacing: Space.sm) {
          if source.styled {
            CalendarStylePicker(
              calendar: calendar, style: style(for: calendar), disabled: unread || sourceOff
            ) { next in
              Task { await setStyle(calendar.key, style: next) }
            }
          }

          Toggle(isOn: shows(calendar.key)) {
            Text(calendar.name)

            if source.writes == "some" {
              Text(calendar.writable == true ? "Visor can add events" : "Read-only")
            }
          }
          .disabled(unread || sourceOff)
        }
        .opacity(sourceOff ? 0.55 : 1)
      }
    } header: {
      HStack(spacing: Space.xs) {
        sourceMark(source.id)
        Text(source.name)
      }
    }.listRowBackground(Palette.panel)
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

  private func setStyle(_ key: String, style: CalendarInfo.Style) async {
    let next = CalendarList.styles(styles, key: key, style: style)

    await store.save(
      app.queries, now: next.map { [.calendarStyles: .object($0)] } ?? [:],
      remove: next == nil ? [.calendarStyles] : [])
    await load()
  }

  private func choose(_ key: String) async {
    await store.save(
      app.queries, now: key == "pi" ? [:] : [.newEventCalendar: .string(key)],
      remove: key == "pi" ? [.newEventCalendar] : [])
    await load()
  }
}

private struct CalendarStylePicker: View {
  let calendar: CalendarInfo
  let style: CalendarInfo.Style?
  let disabled: Bool
  let onChange: (CalendarInfo.Style) -> Void

  @State private var pickingColor = false
  @State private var pickingIcon = false

  private var lookTint: CalendarTint { CalendarTint.of(key: calendar.key, color: calendar.color, style: style) }
  private var lookIcon: CalendarIcon { style?.mark ?? calendar.defaultIcon }
  private var lookColor: Color { Palette.calendar(lookTint) }

  var body: some View {
    HStack(spacing: Space.xxs) {
      colorButton
      iconButton
    }
    .disabled(disabled)
  }

  private var colorButton: some View {
    let chosen = style?.color.map { $0.capitalized } ?? "Default"

    return Button {
      pickingColor.toggle()
    } label: {
      Circle().fill(lookColor).frame(width: 18, height: 18)
        .frame(width: 28, height: 28)
        .contentShape(.rect)
    }
    .buttonStyle(StyleTriggerStyle())
    .hint("Color for \(calendar.name): \(chosen)")
    .anchoredPopover(isPresented: $pickingColor, arrowEdge: .bottom) {
      CalendarColorPopover(
        calendar: calendar, selected: style?.color, defaultTint: calendar.defaultTint
      ) { color in
        onChange(CalendarInfo.Style(color: color, icon: style?.icon))
        pickingColor = false
      }
    }
  }

  private var iconButton: some View {
    let chosen = style?.mark?.label ?? "Default"

    return Button {
      pickingIcon.toggle()
    } label: {
      Image(systemName: lookIcon.symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(lookColor)
        .frame(width: 28, height: 28)
        .contentShape(.rect)
    }
    .buttonStyle(StyleTriggerStyle())
    .hint("Icon for \(calendar.name): \(chosen)")
    .anchoredPopover(isPresented: $pickingIcon, arrowEdge: .bottom) {
      CalendarIconPopover(
        calendar: calendar, selected: style?.mark, defaultIcon: calendar.defaultIcon, tint: lookColor
      ) { icon in
        onChange(CalendarInfo.Style(color: style?.color, icon: icon?.rawValue))
        pickingIcon = false
      }
    }
  }
}

private struct CalendarColorPopover: View {
  let calendar: CalendarInfo
  let selected: String?
  let defaultTint: CalendarTint
  let choose: (String?) -> Void

  private let columns = Array(repeating: GridItem(.fixed(36), spacing: Space.xxs), count: 5)

  var body: some View {
    PopoverPanel(width: 216) {
      LazyVGrid(columns: columns, spacing: Space.xxs) {
        StyleOptionCell(selected: selected == nil, label: "Default") {
          choose(nil)
        } content: {
          Circle().fill(Palette.calendar(defaultTint)).frame(width: 18, height: 18)
        }

        ForEach(CalendarTint.allColors, id: \.self) { name in
          StyleOptionCell(selected: selected == name, label: name.capitalized) {
            choose(name)
          } content: {
            Circle().fill(Palette.calendar(.named(name))).frame(width: 18, height: 18)
          }
        }
      }
      .padding(Space.xxs)
    }
    .accessibilityLabel("Color for \(calendar.name)")
  }
}

private struct CalendarIconPopover: View {
  let calendar: CalendarInfo
  let selected: CalendarIcon?
  let defaultIcon: CalendarIcon
  let tint: Color
  let choose: (CalendarIcon?) -> Void

  private let columns = Array(repeating: GridItem(.fixed(36), spacing: Space.xxs), count: 5)

  var body: some View {
    PopoverPanel(width: 216) {
      LazyVGrid(columns: columns, spacing: Space.xxs) {
        StyleOptionCell(selected: selected == nil, label: "Default") {
          choose(nil)
        } content: {
          Image(systemName: defaultIcon.symbol).font(.system(size: 16, weight: .medium)).foregroundStyle(tint)
        }

        ForEach(CalendarIcon.allCases, id: \.self) { icon in
          StyleOptionCell(selected: selected == icon, label: icon.label) {
            choose(icon)
          } content: {
            Image(systemName: icon.symbol).font(.system(size: 16, weight: .medium)).foregroundStyle(tint)
          }
        }
      }
      .padding(Space.xxs)
    }
    .accessibilityLabel("Icon for \(calendar.name)")
  }
}

private struct StyleOptionCell<Content: View>: View {
  let selected: Bool
  let label: String
  let action: () -> Void
  @ViewBuilder let content: Content
  @State private var hovered = false

  var body: some View {
    Button(action: action) {
      content
        .frame(width: 36, height: 36)
        .background(
          selected ? Palette.panelLight : hovered ? Palette.text.opacity(0.06) : .clear,
          in: .rect(cornerRadius: Space.sm)
        )
        .overlay {
          if selected {
            RoundedRectangle(cornerRadius: Space.sm).strokeBorder(Palette.accent.opacity(0.65), lineWidth: 1)
          }
        }
        .contentShape(.rect(cornerRadius: Space.sm))
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 }
    .hint(label)
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}

private struct StyleTriggerStyle: ButtonStyle {
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        hovered || configuration.isPressed ? Palette.text.opacity(0.08) : .clear,
        in: .rect(cornerRadius: Space.sm)
      )
      .onHover { hovered = $0 }
  }
}
