import Foundation
import Testing

@testable import VisorKit

private func gregorian(firstWeekday: Int, zone: String = "GMT") -> Calendar {
  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = TimeZone(identifier: zone) ?? .gmt
  calendar.locale = Locale(identifier: "en_US")
  calendar.firstWeekday = firstWeekday

  return calendar
}

private func day(_ year: Int, _ month: Int, _ day: Int, in calendar: Calendar) throws -> Date {
  try #require(calendar.date(from: DateComponents(year: year, month: month, day: day)))
}

@Test func aWeekStartsOnTheCalendarsFirstWeekday() throws {
  let sunday = gregorian(firstWeekday: 1)
  let monday = gregorian(firstWeekday: 2)
  let wednesday = try day(2026, 11, 25, in: sunday)

  #expect(CalendarScope.week.period(from: wednesday, calendar: sunday).start == (try day(2026, 11, 22, in: sunday)))
  #expect(CalendarScope.week.period(from: wednesday, calendar: monday).start == (try day(2026, 11, 23, in: monday)))
  let mondayWeek = CalendarScope.week.period(from: wednesday, calendar: monday)

  #expect(CalendarScope.days(in: mondayWeek, calendar: monday).count == 7)
  #expect(CalendarScope.weekdays(calendar: monday).first == "M")
  #expect(CalendarScope.weekdays(calendar: sunday).first == "S")
}

@Test func pagesStepByWholePeriodsAcrossTheYear() throws {
  let calendar = gregorian(firstWeekday: 2)
  let date = try day(2026, 12, 31, in: calendar)

  #expect(CalendarScope.month.period(1, from: date, calendar: calendar).start == (try day(2027, 1, 1, in: calendar)))
  #expect(CalendarScope.month.period(-10, from: date, calendar: calendar).start == (try day(2026, 2, 1, in: calendar)))
  #expect(CalendarScope.day.period(1, from: date, calendar: calendar).start == (try day(2027, 1, 1, in: calendar)))
  #expect(CalendarScope.week.period(1, from: date, calendar: calendar).start == (try day(2027, 1, 4, in: calendar)))
}

@Test func anOffsetFindsThePageHoldingADay() throws {
  let calendar = gregorian(firstWeekday: 1)
  let today = try day(2026, 11, 29, in: calendar)
  let later = try day(2027, 2, 14, in: calendar)

  for scope in CalendarScope.allCases {
    let offset = scope.offset(from: today, to: later, calendar: calendar)

    #expect(scope.period(offset, from: today, calendar: calendar).holds(later))
    #expect(scope.offset(from: later, to: today, calendar: calendar) == -offset)
  }
}

@Test func aDaylightSavingDayIsStillOneDay() throws {
  let calendar = gregorian(firstWeekday: 1, zone: "America/Chicago")
  let march = CalendarScope.month.period(from: try day(2027, 3, 10, in: calendar), calendar: calendar)
  let days = CalendarScope.days(in: march, calendar: calendar)

  #expect(days.count == 31)
  #expect(days.allSatisfy { calendar.component(.hour, from: $0) == 0 })
  #expect(CalendarScope.day.period(from: try day(2027, 3, 14, in: calendar), calendar: calendar).duration == 23 * 3600)
}

@Test func aMonthsGridIsWholeWeeksAroundIt() throws {
  let calendar = gregorian(firstWeekday: 1)
  let november = CalendarScope.month.period(from: try day(2026, 11, 15, in: calendar), calendar: calendar)
  let grid = CalendarScope.grid(november, calendar: calendar)

  #expect(grid.first == november.start)
  #expect(grid.last == (try day(2026, 12, 5, in: calendar)))
  #expect(grid.count == 35)
  #expect(CalendarScope.rows(november, calendar: calendar) == 5)
  #expect(!november.holds(try day(2026, 12, 1, in: calendar)))
  #expect(november.holds(november.start))

  let mondays = CalendarScope.grid(november, calendar: gregorian(firstWeekday: 2))

  #expect(mondays.first == (try day(2026, 10, 26, in: calendar)))
  #expect(mondays.count % 7 == 0)
}

@Test func theWindowHoldsThePagesEitherSide() throws {
  let calendar = gregorian(firstWeekday: 1)
  let today = try day(2026, 11, 30, in: calendar)

  for scope in CalendarScope.allCases {
    let window = scope.window(around: today, calendar: calendar)

    for offset in scope == .year ? 0...0 : -1...1 {
      let page = scope.period(offset, from: today, calendar: calendar)

      #expect(window.start <= page.start && page.end <= window.end, "\(scope) page \(offset)")
    }

    #expect(window.duration <= Double(ServerLimits.server.calendarRangeDays) * 86_400)
  }
}

@Test func zoomingStepsThroughEveryLevelAndStopsAtTheEnds() {
  #expect(CalendarScope.year.zoomedIn == .month)
  #expect(CalendarScope.month.zoomedIn == .week)
  #expect(CalendarScope.week.zoomedIn == .day)
  #expect(CalendarScope.day.zoomedIn == nil)
  #expect(CalendarScope.day.zoomedOut == .week)
  #expect(CalendarScope.year.zoomedOut == nil)
}

@Test func headingsNameThePeriodAndPutTheYearUnderIt() throws {
  let calendar = gregorian(firstWeekday: 1)
  let today = try day(2026, 11, 29, in: calendar)

  #expect(
    CalendarScope.year.heading(
      CalendarScope.year.period(from: today, calendar: calendar), now: today, calendar: calendar)
      == CalendarHeading(title: "2026", subtitle: nil))
  #expect(
    CalendarScope.month.heading(
      CalendarScope.month.period(from: today, calendar: calendar), now: today, calendar: calendar
    ).title == "November")
  #expect(
    CalendarScope.day.heading(CalendarScope.day.period(from: today, calendar: calendar), now: today, calendar: calendar)
      .subtitle?.hasPrefix("Today") == true)
  #expect(
    CalendarScope.week.heading(
      CalendarScope.week.period(from: today, calendar: calendar), now: today, calendar: calendar)
      == CalendarHeading(title: "Nov 29 to Dec 5", subtitle: "2026"))
  #expect(
    CalendarScope.week.heading(
      CalendarScope.week.period(from: try day(2025, 11, 12, in: calendar), calendar: calendar), now: today,
      calendar: calendar
    ).title == "Nov 9 to 15")
  #expect(
    CalendarScope.months(in: CalendarScope.year.period(from: today, calendar: calendar), calendar: calendar).count == 12
  )
}

@Test func overlappingEventsSitSideBySideAndOthersTakeTheWholeWidth() throws {
  let calendar = gregorian(firstWeekday: 1)
  let start = try day(2026, 11, 29, in: calendar)
  let hour = { (from: Double, to: Double) in
    DateInterval(start: start.addingTimeInterval(from * 3600), end: start.addingTimeInterval(to * 3600))
  }

  let placed = CalendarScope.lanes([hour(9, 10), hour(9.5, 11), hour(10, 10.5), hour(12, 13)])

  #expect(placed.map(\.lane) == [0, 1, 0, 0])
  #expect(placed.map(\.of) == [2, 2, 2, 1])
}

@Test func eachDayHoldsTheEventsThatTouchIt() throws {
  let calendar = gregorian(firstWeekday: 1)
  let home = { (id: String, start: String, end: String) in
    #"{"id":"\#(id)","calendar":{"id":"c","name":"Home"},"title":"\#(id)","time":{"kind":"timed","start":"\#(start)","end":"\#(end)"}}"#
  }
  let json =
    #"{"events":[],"home":[\#(home("Overnight", "2026-11-20T22:00:00.000Z", "2026-11-22T02:00:00.000Z")),\#(home("Late", "2026-11-23T23:00:00.000Z", "2026-11-24T00:00:00.000Z"))],"reminder":"10m"}"#
  let days = CalendarDays(
    Occurrence.all(try JSONDecoder().decode(CalendarSources.self, from: Data(json.utf8))), calendar: calendar)

  #expect(days.on(try day(2026, 11, 21, in: calendar)).map(\.title) == ["Overnight"])
  #expect(days.on(try day(2026, 11, 22, in: calendar).addingTimeInterval(3600)).map(\.title) == ["Overnight"])
  #expect(days.on(try day(2026, 11, 23, in: calendar)).map(\.title) == ["Late"])
  #expect(days.on(try day(2026, 11, 24, in: calendar)).isEmpty)
  #expect(days.busy.count == 4)
}

private struct KeyCase: Decodable, Sendable, CustomTestStringConvertible {
  let source: String
  let id: String?
  let key: String

  var testDescription: String { key }
}

@Test(arguments: try sharedFixture("packages/shared/src/calendar/calendar-sources.fixtures.json", as: [KeyCase].self))
private func aCalendarKeysAsTheServerDoes(_ keyCase: KeyCase) throws {
  let time = #"{"kind":"all-day","startDate":"2026-11-29","endDate":"2026-11-30"}"#
  let external = #"[{"id":"e","calendar":{"id":"\#(keyCase.id ?? "")","name":"Work"},"title":"e","time":\#(time)}]"#
  let sources = [
    "pi": #"{"events":[{"id":"e","title":"e","body":"","time":\#(time),"revision":0}],"home":[]}"#,
    "home-assistant": #"{"events":[],"home":\#(external)}"#,
    "google": #"{"events":[],"home":[],"google":\#(external)}"#,
  ]
  let json = try #require(sources[keyCase.source])
  let occurrences = Occurrence.all(try JSONDecoder().decode(CalendarSources.self, from: Data(json.utf8)))

  #expect(occurrences.map(\.calendarKey) == [keyCase.key])
}
