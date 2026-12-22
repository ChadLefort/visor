import Foundation
import Observation
import VisorKit

struct CalendarRead {
  let sources: CalendarSources
  let problems: [String]
  let calendars: CalendarList
  let reminder: String?
}

/// What the server plans the calendar's own items from, so a chat that only runs or answers doesn't read them again.
struct PlannedFrom: Equatable {
  private struct Snooze: Equatable {
    let key: String
    let title: String
    let until: String
  }

  private let todos: [OwnerTodo]?
  private let crons: [Cron]?
  private let snoozes: [Snooze]

  init(_ dashboard: Dashboard?) {
    todos = dashboard?.todos
    crons = dashboard?.crons
    snoozes = (dashboard?.conversations ?? []).compactMap { item in
      item.snoozedUntil.map { Snooze(key: item.key, title: item.summary, until: $0) }
    }
  }
}

@Observable
final class CalendarFeed {
  struct Reading {
    let value: CalendarRead?
    let problem: String?
  }

  private struct Shown: Equatable {
    let sources: Date?
    let calendars: Date?
    let planned: Date?
    let hidden: Set<String>
  }

  var window: DateInterval
  private var hidden: Set<String>
  private var queries: QueryStore?

  private var sources: Cached<CalendarSources>? {
    queries?[CalendarService.sources(from: window.start, to: window.end)]
  }

  private var calendars: Cached<CalendarList>? { queries?[CalendarService.calendars] }

  private var plannedRead: Cached<[PlannedItem]>? {
    queries?[CalendarService.planned(from: window.start, to: window.end)]
  }
  @ObservationIgnored private var grouped: (shown: Shown, days: CalendarDays)?

  init(window: DateInterval) {
    self.window = window
    hidden = CalendarFilterMenu.hidden(UserDefaults.standard.string(forKey: CalendarSettings.hidden) ?? "")
  }

  var reading: Reading {
    let problem = sources?.problem

    guard let sources = sources?.value else { return Reading(value: nil, problem: problem) }

    return Reading(
      value: CalendarRead(
        sources: sources, problems: [sources.homeError, sources.googleError].compactMap { $0 },
        calendars: calendars?.value ?? CalendarList(), reminder: sources.reminder),
      problem: problem)
  }

  var planned: [PlannedItem]? { plannedRead?.value }

  var loading: Bool { sources?.value == nil && sources?.problem == nil }

  var problems: [String] {
    reading.problem.map { [$0] } ?? (reading.value?.problems ?? []) + (plannedRead?.problem.map { [$0] } ?? [])
  }

  var days: CalendarDays {
    guard let read = reading.value else { return CalendarDays() }

    let shown = Shown(
      sources: sources?.updated, calendars: calendars?.updated, planned: plannedRead?.updated, hidden: hidden)

    if let grouped, grouped.shown == shown { return grouped.days }

    let events = Occurrence.all(read.sources, calendars: read.calendars.calendars, planned: planned ?? [])
    let days = CalendarDays(events.filter { event in !event.filterKeys.contains { hidden.contains($0) } })

    grouped = (shown, days)

    return days
  }

  func hide(_ keys: String) {
    hidden = CalendarFilterMenu.hidden(keys)
  }

  func schedules(_ dashboard: Dashboard?) -> [Cron] {
    let shown = Set((planned ?? []).compactMap { $0.kind?.cron })

    return (dashboard?.crons ?? []).filter { shown.contains($0.id) || hidden.contains(PlannedItem.cronKey($0.id)) }
  }

  private func bind(_ queries: QueryStore) { self.queries = queries }

  func follow(_ queries: QueryStore, in window: WindowVisibility = .always) async {
    bind(queries)

    async let sources: Void? = sources?.watch(seen: window.seen)
    async let calendars: Void? = calendars?.watch()

    _ = await (sources, calendars)
  }

  func followPlanned(_ queries: QueryStore) async {
    bind(queries)
    await plannedRead?.watch()
  }

  func load(_ queries: QueryStore) async {
    bind(queries)
    queries.invalidate(CalendarService.root)
  }
}
