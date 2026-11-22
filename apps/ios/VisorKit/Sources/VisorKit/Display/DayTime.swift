import Foundation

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
