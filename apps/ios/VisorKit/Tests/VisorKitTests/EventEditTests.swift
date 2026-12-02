import Foundation
import Testing

@testable import VisorKit

private let linked = """
  {"id":"ev1","title":"Old","body":"","time":{"kind":"timed","start":"2026-11-21T09:00:00.000Z",
  "end":"2026-11-21T10:00:00.000Z","timeZone":"UTC"},"revision":3,
  "links":{"todoIds":["todo-1"],"conversationKeys":["TEST-1"],"urls":["https://example.com"]},
  "reminder":"1h"}
  """

@Test func anEventEditKeepsItsLinksAndSendsTheReminderPicked() throws {
  let event = try JSONDecoder().decode(VisorEvent.self, from: Data(linked.utf8))
  let start = Date(timeIntervalSince1970: 1_800_000_000)
  let body = VisorEvent.edit(
    event, title: " Planning ", notes: "Agenda", location: "", allDay: false, start: start, end: start,
    reminder: .halfHour)

  #expect(body["title"] == .string("Planning"))
  #expect(body["revision"] == .number(3))
  #expect(body["location"] == nil)
  #expect(
    body["links"]
      == .object([
        "todoIds": .array([.string("todo-1")]), "conversationKeys": .array([.string("TEST-1")]),
        "urls": .array([.string("https://example.com")]),
      ]))
  #expect(event.reminder == "1h")
  #expect(body["reminder"] == .string("30m"))
  #expect(
    VisorEvent.edit(event, title: "", notes: "", location: "", allDay: false, start: start, end: start)["reminder"]
      == nil)
}

@Test func anEventWithoutItsOwnReminderGetsTheOwnersDefault() {
  #expect(EventReminder.defaultLabel(allDay: false, fallback: "1h") == "1 hour before")
  #expect(EventReminder.defaultLabel(allDay: false, fallback: nil) == "15 min before")
  #expect(EventReminder.defaultLabel(allDay: true, fallback: "1h") == "Morning of")
}

private func calendars(_ json: String) throws -> [CalendarInfo] {
  try JSONDecoder().decode(CalendarList.self, from: Data(json.utf8)).calendars
}

@Test func showingACalendarOfAHiddenSourceKeepsTheRestHidden() throws {
  let list = try calendars(
    #"{"calendars":[{"key":"pi","name":"Visor","source":"pi"},{"key":"google:a","name":"A","source":"google"},"#
      + #"{"key":"google:b","name":"B","source":"google"},{"key":"google:c","name":"C","source":"google"}]}"#)

  #expect(CalendarInfo.hidden(["google"], showing: "google:a", true, calendars: list) == ["google:b", "google:c"])
  #expect(CalendarInfo.hidden(["google:b", "pi"], showing: "google:b", true, calendars: list) == ["pi"])
  #expect(CalendarInfo.hidden(["pi"], showing: "google:a", false, calendars: list) == ["pi", "google:a"])
  #expect(CalendarInfo.hidden(["pi"], showing: "pi", false, calendars: list) == ["pi"])
  #expect(CalendarInfo.isHidden("google:a", in: ["google"]))
  #expect(!CalendarInfo.isHidden("google:a", in: ["google:b"]))
}

@Test func aNewEventGoesToAPickedCalendarOnlyWhenThereIsAChoice() throws {
  let visorOnly = CalendarList(
    calendars: try calendars(#"{"calendars":[{"key":"pi","name":"Visor","source":"pi","writable":true}]}"#))
  let mixed = CalendarList(
    calendars: try calendars(
      #"{"calendars":[{"key":"pi","name":"Visor","source":"pi","writable":true},"#
        + #"{"key":"google:a","name":"A","source":"google","writable":true},"#
        + #"{"key":"google:r","name":"R","source":"google","writable":false},"#
        + #"{"key":"home-assistant:x","name":"X","source":"home-assistant","writable":false}]}"#))

  #expect(visorOnly.writable.isEmpty)
  #expect(mixed.writable.map(\.key) == ["pi", "google:a"])
}

@Test func aTimedEventNeverEndsWhereItStarts() throws {
  let start = Date(timeIntervalSince1970: 1_800_000_000)
  let body = VisorEvent.edit(
    nil, title: "Call", notes: "", location: "Room 1", allDay: false, start: start, end: start,
    zone: try #require(TimeZone(identifier: "Europe/Paris")))

  #expect(
    body["time"]
      == .object([
        "kind": .string("timed"), "start": .string(ISO8601.string(start)),
        "end": .string(ISO8601.string(start.addingTimeInterval(300))), "timeZone": .string("Europe/Paris"),
      ]))
  #expect(body["location"] == .string("Room 1"))
  #expect(body["revision"] == nil)
}

@Test func anAllDayEventEndsTheDayAfterItsLast() throws {
  let calendar = Calendar.current
  let first = try #require(calendar.date(from: DateComponents(year: 2026, month: 11, day: 21, hour: 15)))
  let last = try #require(calendar.date(from: DateComponents(year: 2026, month: 11, day: 22, hour: 9)))
  let body = VisorEvent.edit(nil, title: "Trip", notes: "", location: "", allDay: true, start: first, end: last)

  #expect(
    body["time"]
      == .object(["kind": .string("all-day"), "startDate": .string("2026-11-21"), "endDate": .string("2026-11-23")]))
}

@Test func relinksAnEventAsTheWebDoes() throws {
  for item in try PlanningLinks.load().relinkedEvent {
    #expect(
      VisorEvent.relinked(item.event, field: item.field, value: item.value, set: item.set) == item.expected,
      "\(item.name)")
  }
}
