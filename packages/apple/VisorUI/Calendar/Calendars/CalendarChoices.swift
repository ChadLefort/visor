import SwiftUI
import VisorKit

struct CalendarChoices {
  let queries: QueryStore
  let store: SettingsStore

  var hidden: [String] { store.names(.hiddenCalendars) }

  var unread: Bool { store.snapshot == nil }

  private var styles: [String: JSONValue] { store.value(.calendarStyles)?.object ?? [:] }

  func style(for calendar: CalendarInfo) -> CalendarInfo.Style? {
    if let saved = styles[calendar.key]?.object {
      return CalendarInfo.Style(color: saved["color"]?.string, icon: saved["icon"]?.string)
    }

    return calendar.style
  }

  func shows(_ key: String) -> Binding<Bool> {
    Binding(get: { !hidden.contains(key) }, set: { on in Task { await hide(key, !on) } })
  }

  func newEvents(_ calendars: CalendarList) -> Binding<String> {
    Binding(get: { calendars.newEvents ?? "pi" }, set: { key in Task { await choose(key) } })
  }

  func setStyle(_ key: String, style: CalendarInfo.Style) async {
    let next = CalendarList.styles(styles, key: key, style: style)

    await store.save(
      queries, now: next.map { [.calendarStyles: .object($0)] } ?? [:],
      remove: next == nil ? [.calendarStyles] : [])
    queries.invalidate(CalendarService.root)
  }

  private func hide(_ key: String, _ hidden: Bool) async {
    await store.save(queries, key, in: .hiddenCalendars, included: hidden)
    queries.invalidate(CalendarService.root)
  }

  private func choose(_ key: String) async {
    await store.save(
      queries, now: key == "pi" ? [:] : [.newEventCalendar: .string(key)],
      remove: key == "pi" ? [.newEventCalendar] : [])
    queries.invalidate(CalendarService.root)
  }
}

struct CalendarSourceMark: View {
  let id: String

  var body: some View {
    switch id {
    case "pi": MascotMark().frame(width: 18, height: 18)
    case "home-assistant": Image("Brand-HomeAssistant").resizable().scaledToFit().frame(width: 18, height: 18)
    case "google": Image("Brand-Google").resizable().scaledToFit().frame(width: 18, height: 18)
    default: EmptyView()
    }
  }
}
