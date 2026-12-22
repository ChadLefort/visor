import Foundation
import Testing

@testable import VisorKit

@Test func plannedItemsLandOnTheServersDayWithTheirKindsLook() throws {
  let json = #"""
    [
      {"id":"todo-1","kind":"todo","title":"Pay rent","day":"2026-11-24","at":"2026-11-24T12:00:00.000Z","todo":"todo-1"},
      {"id":"chat-1","kind":"snoozed","title":"Wake","day":"2026-11-25","at":"2026-11-25T15:00:00.000Z","chat":"chat-1"},
      {"id":"cron-1:2026-11-25","kind":"run","title":"Paperless","day":"2026-11-25","at":"2026-11-25T12:46:00.000Z",
       "cron":"cron-1","runs":{"times":["2026-11-25T12:46:00.000Z","2026-11-25T13:46:00.000Z"],"label":"Every hour, 2 runs"}},
      {"id":"later","kind":"meeting","title":"Later","day":"2026-11-25","at":"2026-11-25T09:00:00.000Z"}
    ]
    """#
  let planned = try JSONDecoder().decode([PlannedItem].self, from: Data(json.utf8))
  let sources = try JSONDecoder().decode(CalendarSources.self, from: Data(#"{"events":[],"home":[]}"#.utf8))
  let days = CalendarDays(Occurrence.all(sources, planned: planned))
  let today = try #require(ISO8601.day("2026-11-24"))
  let tomorrow = try #require(ISO8601.day("2026-11-25"))
  let rent = try #require(days.on(today).first)
  let next = days.on(tomorrow)

  #expect(planned.last?.kind == nil)
  #expect([rent.title, rent.calendarName] == ["Pay rent", "Due todo"])
  #expect(rent.tint == .named("yellow"))
  #expect(rent.filterKeys == ["todo"])
  #expect(next.map(\.calendarName) == ["Agent run", "Wakes"])
  #expect(next.map(\.tint) == [.named("teal"), .named("purple")])
  #expect(next.first?.location == "Every hour, 2 runs")
  #expect(planned[2].runs?.times == ["2026-11-25T12:46:00.000Z", "2026-11-25T13:46:00.000Z"].compactMap(ISO8601.date))
  #expect(next.first?.filterKeys == ["run", "cron:cron-1"])
}
