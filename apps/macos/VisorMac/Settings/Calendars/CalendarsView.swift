import SwiftUI
import VisorKit

struct CalendarsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  private var list: Cached<CalendarList> { app.queries[CalendarService.calendars] }

  var body: some View {
    SettingsList {
      if let calendars = list.value {
        newEvents(calendars)

        ForEach(calendars.groups) { group in section(group) }
      } else if let problem = list.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Loading the calendars",
          sections: [
            GhostSection("New events", [.button("New events go to")]),
            GhostSection("Visor", [.toggle("Visor")]),
            GhostSection(
              "Google", [.toggle("Personal"), .toggle("Work"), .toggle("Family"), .toggle("Birthdays")]),
          ])
      }
    }
    .task {
      async let settings: Void = store.load(app.queries)
      async let calendars: Void = list.watch()

      _ = await (settings, calendars)
    }
  }

  private var hidden: [String] { store.names(.hiddenCalendars) }

  private var styles: [String: JSONValue] { store.value(.calendarStyles)?.object ?? [:] }

  private var unread: Bool { store.snapshot == nil }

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
      set: { on in Task { await hide(key, !on) } }
    )
  }

  private func hide(_ key: String, _ hidden: Bool) async {
    await store.save(app.queries, key, in: .hiddenCalendars, included: hidden)
    app.queries.invalidate(CalendarService.root)
  }

  private func setStyle(_ key: String, style: CalendarInfo.Style) async {
    let next = CalendarList.styles(styles, key: key, style: style)

    await store.save(
      app.queries, now: next.map { [.calendarStyles: .object($0)] } ?? [:],
      remove: next == nil ? [.calendarStyles] : [])
    app.queries.invalidate(CalendarService.root)
  }

  private func choose(_ key: String) async {
    await store.save(
      app.queries, now: key == "pi" ? [:] : [.newEventCalendar: .string(key)],
      remove: key == "pi" ? [.newEventCalendar] : [])
    app.queries.invalidate(CalendarService.root)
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
    .buttonStyle(QuietButtonStyle(selected: pickingColor))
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
    .buttonStyle(QuietButtonStyle(selected: pickingIcon))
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

  var body: some View {
    Button(action: action) {
      content.frame(width: 36, height: 36)
    }
    .buttonStyle(QuietButtonStyle(selected: selected))
    .hint(label)
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}
