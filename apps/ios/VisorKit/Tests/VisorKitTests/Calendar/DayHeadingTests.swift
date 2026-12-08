import Foundation
import Testing

@testable import VisorKit

private let calendar = {
  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = .gmt

  return calendar
}()

@Test func aDayIsHeadedTodayTomorrowOrByItsDate() throws {
  let now = try #require(ISO8601.date("2030-04-15T12:00:00Z"))

  #expect(DayHeading.of(now.addingTimeInterval(3600), now: now, calendar: calendar) == "Today")
  #expect(DayHeading.of(now.addingTimeInterval(86_400), now: now, calendar: calendar) == "Tomorrow")

  let later = now.addingTimeInterval(3 * 86_400)

  #expect(DayHeading.of(later, now: now, calendar: calendar) == later.formatted(.dateTime.weekday(.wide).month().day()))
}

@Test func anAllDayEventSaysItsDayOrItsDays() throws {
  let start = try #require(calendar.date(from: DateComponents(year: 2030, month: 4, day: 15)))
  let next = try #require(calendar.date(byAdding: .day, value: 1, to: start))
  let third = try #require(calendar.date(byAdding: .day, value: 3, to: start))

  #expect(EventWhen.text(start: start, end: next, allDay: true, calendar: calendar).hasSuffix(", all day"))
  #expect(EventWhen.text(start: start, end: nil, allDay: true, calendar: calendar).hasSuffix(", all day"))

  let days = EventWhen.text(start: start, end: third, allDay: true, calendar: calendar)
  let last = try #require(calendar.date(byAdding: .day, value: 2, to: start))

  #expect(days == "\(start.formatted(.dateTime.month().day())) to \(last.formatted(.dateTime.month().day()))")
}

@Test func aTimedEventSaysWhenItEndsOnlyWhenItsGiven() throws {
  let now = try #require(ISO8601.date("2030-04-15T12:00:00Z"))
  let end = now.addingTimeInterval(3600)

  #expect(
    EventWhen.text(start: now, end: end, allDay: false).hasSuffix(
      " to \(end.formatted(date: .omitted, time: .shortened))"))
  #expect(!EventWhen.text(start: now, end: nil, allDay: false).contains(" to "))
}
