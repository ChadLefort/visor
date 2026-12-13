import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- two ways to hide a calendar
/// Hides calendars for every device through the server. The Calendar page's filter menu hides them on this
/// iPhone only.
struct CalendarsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var list = Resource<CalendarList>()

  var body: some View {
    CardList {
      if let calendars = list.value {
        ForEach(calendars.errors ?? [], id: \.self) { error in
          Text(error).font(.footnote).foregroundStyle(Palette.red).cardHeader()
        }

        newEvents(calendars)

        ForEach(calendars.groups) { group in card(group) }

        Text("Hidden calendars stay out of Calendar, Needs you and reminders on every device.").cardFooter()
      }
    }
    .overlay { ResourceStatus(resource: list, failure: "Couldn't load") }
    .pageTitle("Calendars")
    .task { await refresh() }
    .mascotRefreshable { await refresh() }
  }

  private var hidden: [String] { store.value(.hiddenCalendars)?.array?.compactMap(\.string) ?? [] }

  private var unread: Bool { store.read.value == nil }

  private func load() async { await list.load(app.client) { try await $0.calendars() } }

  private func refresh() async {
    async let settings: Void = store.load(app.client)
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

    Text("Visor, or a Google calendar the agent's account can add to.").cardFooter()
  }

  @ViewBuilder
  private func card(_ group: CalendarGroup) -> some View {
    let source = group.source
    let sourceOff = source.hideable && hidden.contains(source.id)

    if source.hideable { Text(source.name).cardTitle() }

    SwipeCard(inset: 16) {
      if source.hideable {
        Toggle("Show \(source.name) calendars", isOn: shows(source.id)).disabled(unread).cardRowSurface()
      }

      ForEach(group.calendars, id: \.key) { calendar in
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
        .cardRowSurface()
      }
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
