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

    #expect(scope.period(offset, from: today, calendar: calendar).contains(later))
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

    #expect(window.duration <= 366 * 86_400)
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
