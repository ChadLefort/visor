import Foundation

public enum CalendarScope: String, CaseIterable, Sendable {
  case day, week, month

  private var component: Calendar.Component {
    switch self {
    case .day: .day
    case .week: .weekOfYear
    case .month: .month
    }
  }

  public func period(_ offset: Int = 0, from date: Date, calendar: Calendar = .current) -> DateInterval {
    let start = Self.interval(of: component, for: date, calendar: calendar).start
    let moved = calendar.date(byAdding: component, value: offset, to: start) ?? start

    return Self.interval(of: component, for: moved, calendar: calendar)
  }

  public func offset(from date: Date, to other: Date, calendar: Calendar = .current) -> Int {
    let start = period(from: date, calendar: calendar).start
    let end = period(from: other, calendar: calendar).start

    return calendar.dateComponents([component], from: start, to: end).value(for: component) ?? 0
  }

  public func window(around date: Date, calendar: Calendar = .current) -> DateInterval {
    let unit: CalendarScope = self == .day ? .week : .month
    let start = unit.period(-1, from: date, calendar: calendar).start
    let end = unit.period(1, from: date, calendar: calendar).end

    return DateInterval(start: start, end: end)
  }

  public func title(_ period: DateInterval, now: Date = .now, calendar: Calendar = .current) -> String {
    let thisYear = calendar.isDate(period.start, equalTo: now, toGranularity: .year)
    let day: Date.FormatStyle = thisYear ? .dateTime.month().day() : .dateTime.month().day().year()

    switch self {
    case .day:
      return period.start.formatted(thisYear ? .dateTime.weekday(.wide).month().day() : .dateTime.month().day().year())
    case .week:
      let last = calendar.date(byAdding: .day, value: -1, to: period.end) ?? period.start

      return "\(period.start.formatted(day)) to \(last.formatted(day))"
    case .month:
      return period.start.formatted(.dateTime.month(.wide).year())
    }
  }

  public static func days(in period: DateInterval, calendar: Calendar = .current) -> [Date] {
    var days: [Date] = []
    var day = calendar.startOfDay(for: period.start)

    while day < period.end {
      days.append(day)

      guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }

      day = next
    }

    return days
  }

  public static func grid(_ month: DateInterval, calendar: Calendar = .current) -> [Date] {
    let last = calendar.date(byAdding: .day, value: -1, to: month.end) ?? month.start
    let start = interval(of: .weekOfYear, for: month.start, calendar: calendar).start
    let end = interval(of: .weekOfYear, for: last, calendar: calendar).end

    return days(in: DateInterval(start: start, end: end), calendar: calendar)
  }

  public static func weekdays(calendar: Calendar = .current) -> [String] {
    let symbols = calendar.veryShortStandaloneWeekdaySymbols
    let first = calendar.firstWeekday - 1

    return Array(symbols[first...] + symbols[..<first])
  }

  private static func interval(of component: Calendar.Component, for date: Date, calendar: Calendar) -> DateInterval {
    calendar.dateInterval(of: component, for: date) ?? DateInterval(start: calendar.startOfDay(for: date), duration: 0)
  }
}
