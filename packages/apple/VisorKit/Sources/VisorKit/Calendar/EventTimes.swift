import Foundation

/// When an event being edited starts and ends. An all-day event's end is its last day, where the wire has the day after.
public struct EventTimes: Sendable, Hashable {
  public var allDay: Bool {
    get { days }
    set {
      guard newValue != days else { return }

      days = newValue
      first = newValue ? calendar.startOfDay(for: first) : hour(9, on: first)
      end = newValue ? calendar.startOfDay(for: end) : hour(10, on: end)
    }
  }

  /// Moving the start takes the end along, so the event keeps its length.
  public var start: Date {
    get { first }
    set {
      end = days ? movedDay(to: newValue) : movedTime(to: newValue)
      first = days ? calendar.startOfDay(for: newValue) : newValue
    }
  }

  public var end: Date

  private var days: Bool
  private var first: Date
  private let calendar: Calendar

  /// A new event on a day: the next full hour today, 9:00 on any other day.
  public init(on day: Date, now: Date = .now, calendar: Calendar = .current) {
    self.calendar = calendar
    days = false

    if calendar.isDate(day, inSameDayAs: now) {
      first = calendar.nextDate(after: now, matching: DateComponents(minute: 0), matchingPolicy: .nextTime) ?? now
    } else {
      first = calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
    }

    end = first.addingTimeInterval(3600)
  }

  public init?(_ time: CalendarTime, calendar: Calendar = .current) {
    guard let interval = time.interval else { return nil }

    self.calendar = calendar
    days = time.allDay
    first = interval.start
    end = time.allDay ? calendar.date(byAdding: .day, value: -1, to: interval.end) ?? interval.start : interval.end
  }

  public var problem: String? {
    let reversed = days ? calendar.startOfDay(for: end) < calendar.startOfDay(for: first) : end <= first

    return reversed ? "Ends before it starts." : nil
  }

  private func hour(_ hour: Int, on day: Date) -> Date {
    calendar.date(bySettingHour: hour, minute: 0, second: 0, of: day) ?? day
  }

  private func movedDay(to next: Date) -> Date {
    let span = calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: first), to: calendar.startOfDay(for: end))
    let day = calendar.startOfDay(for: next)

    return calendar.date(byAdding: .day, value: max(span.day ?? 0, 0), to: day) ?? day
  }

  /// The length counts on the clock, as the web does, so a move across a daylight saving change keeps the times shown.
  private func movedTime(to next: Date) -> Date {
    let span = max(clock(end).timeIntervalSince(clock(first)), 0)
    var plain = calendar

    plain.timeZone = .gmt

    let moved = plain.dateComponents(
      [.year, .month, .day, .hour, .minute, .second], from: clock(next).addingTimeInterval(span))

    return calendar.date(from: moved) ?? next.addingTimeInterval(span)
  }

  private func clock(_ date: Date) -> Date {
    date.addingTimeInterval(TimeInterval(calendar.timeZone.secondsFromGMT(for: date)))
  }
}
