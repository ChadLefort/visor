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

  private var choices: CalendarChoices { CalendarChoices(queries: app.queries, store: store) }

  private func newEvents(_ calendars: CalendarList) -> some View {
    let targets = calendars.newEventChoices(hidden: Set(choices.hidden))

    return Section {
      LabeledContent("New events go to") {
        BoardPicker(
          title: "New events go to",
          selection: choices.newEvents(calendars),
          choices: targets.map { ($0.key, $0.name) }
        )
        .disabled(choices.unread || targets.count < 2)
      }
    } header: {
      Text("New events")
    } footer: {
      VStack(alignment: .leading, spacing: Space.xxs) {
        ForEach(calendars.errors, id: \.self) { Text($0).foregroundStyle(Palette.red) }
        Text("Hidden calendars also skip Needs you and reminders, on every device.")
      }
    }
  }

  private func section(_ group: CalendarGroup) -> some View {
    let source = group.source
    let sourceOff = source.hideable && choices.hidden.contains(source.id)

    return Section {
      if source.hideable {
        Toggle("Show \(source.name) calendars", isOn: choices.shows(source.id)).disabled(choices.unread)
      }

      ForEach(group.calendars, id: \.key) { calendar in
        HStack(spacing: Space.sm) {
          if source.styled {
            CalendarStylePicker(
              calendar: calendar, style: choices.style(for: calendar), disabled: choices.unread || sourceOff
            ) { next in
              Task { await choices.setStyle(calendar.key, style: next) }
            }
          }

          Toggle(isOn: choices.shows(calendar.key)) {
            Text(calendar.name)

            if source.writes == "some" {
              Text(calendar.writable ? "Visor can add events" : "Read-only")
            }
          }
          .disabled(choices.unread || sourceOff)
        }
        .opacity(sourceOff ? 0.55 : 1)
      }
    } header: {
      HStack(spacing: Space.xs) {
        CalendarSourceMark(id: source.id)
        Text(source.name)
      }
    }.listRowBackground(Palette.panel)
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
        .frame(width: ControlHeight.regular, height: ControlHeight.regular)
        .contentShape(.rect)
    }
    .buttonStyle(QuietButtonStyle(selected: pickingColor))
    .hint("Color for \(calendar.name): \(chosen)")
    .anchoredPopover(isPresented: $pickingColor, arrowEdge: .bottom) {
      StyleOptions(
        title: "Color for \(calendar.name)", options: CalendarTint.allColors, selected: style?.color,
        label: \.capitalized
      ) { color in
        onChange(CalendarInfo.Style(color: color, icon: style?.icon))
        pickingColor = false
      } mark: { color in
        Circle().fill(Palette.calendar(color.map(CalendarTint.named) ?? calendar.defaultTint))
          .frame(width: 18, height: 18)
      }
    }
  }

  private var iconButton: some View {
    let chosen = style?.mark?.label ?? "Default"

    return Button {
      pickingIcon.toggle()
    } label: {
      Image(systemName: lookIcon.symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(lookColor)
        .frame(width: ControlHeight.regular, height: ControlHeight.regular)
        .contentShape(.rect)
    }
    .buttonStyle(QuietButtonStyle(selected: pickingIcon))
    .hint("Icon for \(calendar.name): \(chosen)")
    .anchoredPopover(isPresented: $pickingIcon, arrowEdge: .bottom) {
      StyleOptions(
        title: "Icon for \(calendar.name)", options: CalendarIcon.allCases, selected: style?.mark, label: \.label
      ) { icon in
        onChange(CalendarInfo.Style(color: style?.color, icon: icon?.rawValue))
        pickingIcon = false
      } mark: { icon in
        Image(systemName: (icon ?? calendar.defaultIcon).symbol).font(.system(size: 16, weight: .medium))
          .foregroundStyle(lookColor)
      }
    }
  }
}

private struct StyleOptions<Option: Hashable, Mark: View>: View {
  let title: String
  let options: [Option]
  let selected: Option?
  let label: (Option) -> String
  let choose: (Option?) -> Void
  @ViewBuilder let mark: (Option?) -> Mark

  var body: some View {
    PopoverPanel(width: 216) {
      LazyVGrid(columns: Array(repeating: GridItem(.fixed(36), spacing: Space.xxs), count: 5), spacing: Space.xxs) {
        cell(nil)
        ForEach(options, id: \.self) { cell($0) }
      }
      .padding(Space.xxs)
    }
    .accessibilityLabel(title)
  }

  private func cell(_ option: Option?) -> some View {
    StyleOptionCell(selected: selected == option, label: option.map(label) ?? "Default") {
      choose(option)
    } content: {
      mark(option)
    }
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
