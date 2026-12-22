import Foundation

public struct CalendarHeading: Equatable, Sendable {
  public let title: String
  public let subtitle: String?
}

public enum CalendarScope: String, CaseIterable, Sendable {
  case day, week, month, year

  public var zoomedIn: CalendarScope? {
    switch self {
    case .day: nil
    case .week: .day
    case .month: .week
    case .year: .month
    }
  }

  public var zoomedOut: CalendarScope? {
    switch self {
    case .day: .week
    case .week: .month
    case .month: .year
    case .year: nil
    }
  }

  private var component: Calendar.Component {
    switch self {
    case .day: .day
    case .week: .weekOfYear
    case .month: .month
    case .year: .year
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

  // oxlint-disable-next-line visor/comments -- the server reads at most a year at once
  // The server reads at most a year at once, so a year is read on its own and the rest as three months, which
  // a day, week or month page and its neighbours all share.
  public func window(around date: Date, calendar: Calendar = .current) -> DateInterval {
    if self == .year { return period(from: date, calendar: calendar) }

    let start = Self.month.period(-1, from: date, calendar: calendar).start
    let end = Self.month.period(1, from: date, calendar: calendar).end

    return DateInterval(start: start, end: end)
  }

  public func heading(_ period: DateInterval, now: Date = .now, calendar: Calendar = .current) -> CalendarHeading {
    let format = { (style: Date.FormatStyle, date: Date) in
      var style = style

      style.calendar = calendar
      style.locale = calendar.locale ?? .current
      style.timeZone = calendar.timeZone

      return date.formatted(style)
    }

    let thisYear = calendar.isDate(period.start, equalTo: now, toGranularity: .year)
    let year = format(.dateTime.year(), period.start)
    let date: Date.FormatStyle = thisYear ? .dateTime.month().day() : .dateTime.month().day().year()

    switch self {
    case .day:
      let day = format(date, period.start)

      return CalendarHeading(
        title: format(.dateTime.weekday(.wide), period.start),
        subtitle: calendar.isDate(period.start, inSameDayAs: now) ? "Today, \(day)" : day)
    case .week:
      let last = calendar.date(byAdding: .day, value: -1, to: period.end) ?? period.start
      let end = format(
        calendar.isDate(period.start, equalTo: last, toGranularity: .month) ? .dateTime.day() : .dateTime.month().day(),
        last)

      return CalendarHeading(title: "\(format(.dateTime.month().day(), period.start)) to \(end)", subtitle: year)
    case .month:
      return CalendarHeading(title: format(.dateTime.month(.wide), period.start), subtitle: year)
    case .year:
      return CalendarHeading(title: year, subtitle: nil)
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

  public static func months(in year: DateInterval, calendar: Calendar = .current) -> [DateInterval] {
    (0..<12).map { Self.month.period($0, from: year.start, calendar: calendar) }
  }

  public static func weekdays(calendar: Calendar = .current, short: Bool = false) -> [String] {
    let symbols = short ? calendar.shortStandaloneWeekdaySymbols : calendar.veryShortStandaloneWeekdaySymbols
    let first = calendar.firstWeekday - 1

    return Array(symbols[first...] + symbols[..<first])
  }

  public static func lanes(_ spans: [DateInterval]) -> [(lane: Int, of: Int)] {
    var placed = Array(repeating: (lane: 0, of: 1), count: spans.count)
    var group: [Int] = []
    var ends: [Date] = []
    var groupEnd = Date.distantPast

    func close() {
      for index in group { placed[index].of = ends.count }

      group = []
      ends = []
    }

    for index in spans.indices.sorted(by: { spans[$0].start < spans[$1].start }) {
      let span = spans[index]

      if span.start >= groupEnd { close() }

      let lane = ends.firstIndex { $0 <= span.start } ?? ends.count

      if lane == ends.count { ends.append(span.end) } else { ends[lane] = span.end }

      placed[index].lane = lane
      group.append(index)
      groupEnd = max(groupEnd, span.end)
    }

    close()

    return placed
  }

  public static func rows(_ month: DateInterval, calendar: Calendar = .current) -> Int {
    grid(month, calendar: calendar).count / 7
  }

  private static func interval(of component: Calendar.Component, for date: Date, calendar: Calendar) -> DateInterval {
    calendar.dateInterval(of: component, for: date) ?? DateInterval(start: calendar.startOfDay(for: date), duration: 0)
  }
}

extension DateInterval {
  // oxlint-disable-next-line visor/comments -- Foundation's DateInterval.contains includes the end
  /// `contains` counts the end too, which is the first moment of the next period.
  public func holds(_ date: Date) -> Bool { start <= date && date < end }
}
