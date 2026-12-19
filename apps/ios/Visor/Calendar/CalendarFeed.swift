import Foundation
import Observation
import VisorKit

struct CalendarRead {
  let sources: CalendarSources
  let problems: [String]
  let calendars: CalendarList
  let reminder: String?
}

@Observable
final class CalendarFeed {
  let reading = Resource<CalendarRead>()
  let planned = Resource<[PlannedItem]>()
  private(set) var days = CalendarDays()
  var window: DateInterval
  private var hidden: Set<String>

  init(window: DateInterval) {
    self.window = window
    hidden = CalendarFilterMenu.hidden(UserDefaults.standard.string(forKey: CalendarSettings.hidden) ?? "")
  }

  var loading: Bool { reading.value == nil && reading.problem == nil }

  var problems: [String] {
    reading.problem.map { [$0] } ?? (reading.value?.problems ?? []) + (planned.problem.map { [$0] } ?? [])
  }

  func hide(_ keys: String) {
    hidden = CalendarFilterMenu.hidden(keys)
    regroup()
  }

  func schedules(_ dashboard: Dashboard?) -> [Cron] {
    let shown = Set((planned.value ?? []).compactMap { $0.kind?.cron })

    return (dashboard?.crons ?? []).filter { shown.contains($0.id) || hidden.contains(PlannedItem.cronKey($0.id)) }
  }

  func load(_ client: VisorClient?) async {
    let window = window

    await reading.load(client) { client in
      async let calendars = client.calendars()
      let sources = try await client.calendar(from: window.start, to: window.end)
      let list = (try? await calendars) ?? CalendarList()

      guard window == self.window else { throw CancellationError() }

      return CalendarRead(
        sources: sources, problems: [sources.homeError, sources.googleError].compactMap { $0 }, calendars: list,
        reminder: sources.reminder)
    }
    regroup()
  }

  func loadPlanned(_ client: VisorClient?) async {
    let window = window

    await planned.load(client) { client in
      let items = try await client.planned(from: window.start, to: window.end)

      guard window == self.window else { throw CancellationError() }

      return items
    }
    regroup()
  }

  private func regroup() {
    guard let read = reading.value else {
      days = CalendarDays()
      return
    }

    let events = Occurrence.all(read.sources, calendars: read.calendars.calendars, planned: planned.value ?? [])

    days = CalendarDays(events.filter { event in !event.filterKeys.contains { hidden.contains($0) } })
  }
}
