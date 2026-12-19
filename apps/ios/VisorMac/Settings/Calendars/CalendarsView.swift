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
      async let settings: Void = store.load(app.client)
      async let calendars: Void = load()

      _ = await (settings, calendars)
    }
  }

  private var hidden: [String] { store.value(.hiddenCalendars)?.array?.compactMap(\.string) ?? [] }

  private var unread: Bool { store.read.value == nil }

  private func load() async { await list.load(app.client) { try await $0.calendars() } }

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
        Toggle(isOn: shows(calendar.key)) {
          Text(calendar.name)

          if source.writes == "some" {
            Text(calendar.writable == true ? "Visor can add events" : "Read-only")
          }
        }
        .disabled(unread || sourceOff)
      }
    } header: {
      Text(source.name)
    }.listRowBackground(Palette.panel)
  }

  private func shows(_ key: String) -> Binding<Bool> {
    Binding(
      get: { !hidden.contains(key) },
      set: { on in Task { await hide(CalendarList.hidden(hidden, key: key, shown: on)) } }
    )
  }

  private func hide(_ keys: [String]) async {
    await store.save(
      app.client, now: keys.isEmpty ? [:] : [.hiddenCalendars: .array(keys.map(JSONValue.string))],
      remove: keys.isEmpty ? [.hiddenCalendars] : [])
    await load()
  }

  private func choose(_ key: String) async {
    await store.save(
      app.client, now: key == "pi" ? [:] : [.newEventCalendar: .string(key)],
      remove: key == "pi" ? [.newEventCalendar] : [])
    await load()
  }
}
