import Foundation
import Testing

@testable import VisorKit

private let linked = """
  {"id":"ev1","title":"Old","body":"","time":{"kind":"timed","start":"2026-11-21T09:00:00.000Z",
  "end":"2026-11-21T10:00:00.000Z","timeZone":"UTC"},"revision":3,
  "links":{"todoIds":["todo-1"],"conversationKeys":["TEST-1"],"urls":["https://example.com"]},
  "reminder":{"minutes":15}}
  """

@Test func anEventEditKeepsTheLinksAndReminderThePhoneDoesntShow() throws {
  let event = try JSONDecoder().decode(VisorEvent.self, from: Data(linked.utf8))
  let start = Date(timeIntervalSince1970: 1_800_000_000)
  let body = VisorEvent.edit(
    event, title: " Planning ", notes: "Agenda", location: "", allDay: false, start: start, end: start)

  #expect(body["title"] == .string("Planning"))
  #expect(body["revision"] == .number(3))
  #expect(body["location"] == nil)
  #expect(
    body["links"]
      == .object([
        "todoIds": .array([.string("todo-1")]), "conversationKeys": .array([.string("TEST-1")]),
        "urls": .array([.string("https://example.com")]),
      ]))
  #expect(body["reminder"] == .object(["minutes": .number(15)]))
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
