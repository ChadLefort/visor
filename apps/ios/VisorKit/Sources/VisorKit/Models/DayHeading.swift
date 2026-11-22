import Foundation

/// How a list heads a day: Today, Tomorrow, or its weekday and date.
public enum DayHeading {
  public static func of(_ day: Date, now: Date = .now, calendar: Calendar = .current) -> String {
    if calendar.isDate(day, inSameDayAs: now) { return "Today" }

    if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(day, inSameDayAs: tomorrow) {
      return "Tomorrow"
    }

    return day.formatted(.dateTime.weekday(.wide).month().day())
  }
}

/// When an event happens, as a row or its page says it: an all-day one's day or days, a timed one's
/// start and, where it's given, its end.
public enum EventWhen {
  /// `end` is exclusive for an all-day event, as the server keeps it.
  public static func text(start: Date, end: Date?, allDay: Bool, calendar: Calendar = .current) -> String {
    let day = start.formatted(.dateTime.weekday(.abbreviated).month().day())

    if allDay {
      let last = end.flatMap { calendar.date(byAdding: .day, value: -1, to: $0) } ?? start

      return calendar.isDate(start, inSameDayAs: last)
        ? "\(day), all day"
        : "\(start.formatted(.dateTime.month().day())) to \(last.formatted(.dateTime.month().day()))"
    }

    let starts = start.formatted(.dateTime.weekday(.abbreviated).month().day().hour().minute())

    return end.map { "\(starts) to \($0.formatted(date: .omitted, time: .shortened))" } ?? starts
  }
}

/// When something happens, as a row shows it: the time today, otherwise `otherwise`'s words.
public enum DayTime {
  public static func text(
    _ date: Date, otherwise: Date.FormatStyle, calendar: Calendar = .current, now: Date = .now
  ) -> String {
    guard calendar.isDate(date, inSameDayAs: now) else { return date.formatted(otherwise) }

    let today = Date.FormatStyle(
      date: .omitted, time: .shortened, locale: otherwise.locale, calendar: calendar, timeZone: calendar.timeZone)

    return date.formatted(today)
  }
}
