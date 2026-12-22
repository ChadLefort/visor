import Foundation
import Testing

@testable import VisorKit

private let newYork: Calendar = {
  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = TimeZone(identifier: "America/New_York") ?? .gmt

  return calendar
}()

private func at(_ wallClock: String) throws -> Date {
  try #require(CronDraft.date(wallClock: wallClock, calendar: newYork))
}

private func shown(_ date: Date) -> String { CronDraft.wallClock(date, calendar: newYork) }

private func event(time: String) throws -> VisorEvent {
  try JSONDecoder().decode(
    VisorEvent.self, from: Data(#"{"id":"ev1","title":"Trip","body":"","time":\#(time),"revision":3}"#.utf8))
}

@Test func anAllDayEventSavedUntouchedKeepsItsDays() throws {
  let trip = try event(time: #"{"kind":"all-day","startDate":"2030-04-15","endDate":"2030-04-18"}"#)
  let times = try #require(EventTimes(trip.time))
  let body = VisorEvent.edit(
    trip, title: trip.title, notes: "", location: "", allDay: times.allDay, start: times.start, end: times.end)

  #expect(ISO8601.day(times.end) == "2030-04-17")
  #expect(
    body["time"]
      == .object(["kind": .string("all-day"), "startDate": .string("2030-04-15"), "endDate": .string("2030-04-18")]))
}

@Test func aNewEventStartsTheNextHourTodayAndAtNineOnOtherDays() throws {
  let now = try at("2030-04-15T13:20")
  let today = EventTimes(on: try at("2030-04-15T00:00"), now: now, calendar: newYork)
  let later = EventTimes(on: try at("2030-04-20T00:00"), now: now, calendar: newYork)

  #expect([today.start, today.end].map(shown) == ["2030-04-15T14:00", "2030-04-15T15:00"])
  #expect([later.start, later.end].map(shown) == ["2030-04-20T09:00", "2030-04-20T10:00"])
}

@Test func theAllDaySwitchKeepsTheDaysAndGivesNineToTenBack() throws {
  var times = EventTimes(on: try at("2030-04-15T00:00"), now: try at("2030-04-01T08:00"), calendar: newYork)

  times.end = try at("2030-04-17T16:30")
  times.allDay = true
  #expect([times.start, times.end].map(shown) == ["2030-04-15T00:00", "2030-04-17T00:00"])

  times.allDay = false
  #expect([times.start, times.end].map(shown) == ["2030-04-15T09:00", "2030-04-17T10:00"])
}

@Test func movingTheStartKeepsTheLengthAsTheWebDoes() throws {
  var timed = EventTimes(on: try at("2030-04-15T00:00"), now: try at("2030-04-01T08:00"), calendar: newYork)

  timed.end = try at("2030-04-15T10:30")
  timed.start = try at("2030-04-16T23:00")
  #expect(shown(timed.end) == "2030-04-17T00:30")

  var days = EventTimes(on: try at("2030-04-15T00:00"), now: try at("2030-04-01T08:00"), calendar: newYork)

  days.allDay = true
  days.end = try at("2030-04-17T00:00")
  days.start = try at("2030-05-01T00:00")
  #expect(shown(days.end) == "2030-05-03T00:00")
}

@Test func movingTheStartAcrossAClockChangeKeepsTheTimesShown() throws {
  var times = EventTimes(on: try at("2030-03-01T00:00"), now: try at("2030-02-01T08:00"), calendar: newYork)

  times.start = try at("2030-03-01T22:00")
  times.end = try at("2030-03-02T08:00")
  times.start = try at("2030-03-09T22:00")

  #expect(shown(times.end) == "2030-03-10T08:00")
}

@Test func anEndBeforeItsStartIsAProblem() throws {
  var times = EventTimes(on: try at("2030-04-15T00:00"), now: try at("2030-04-01T08:00"), calendar: newYork)

  #expect(times.problem == nil)

  times.end = times.start
  #expect(times.problem == "Ends before it starts.")

  times.allDay = true
  #expect(times.problem == nil)

  times.end = try at("2030-04-14T12:00")
  #expect(times.problem == "Ends before it starts.")
}
