import Foundation

extension Dashboard {
  /// What is left of today on the calendar. Nil while a calendar's first read is still going and nothing else is on.
  public func today(calendars: [CalendarInfo], now: Date = .now) -> [Occurrence]? {
    guard let upcoming else { return [] }

    let left = Occurrence.all(upcoming, calendars: calendars)
      .filter { $0.on(now) && ($0.allDay || $0.end > now) }

    return left.isEmpty && upcoming.reading == true ? nil : left
  }
}
