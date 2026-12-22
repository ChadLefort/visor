import Foundation

/// The month a date picker shows and the day its keys are on.
public struct MonthPicker: Equatable, Sendable {
  public private(set) var day: Date
  private let earliest: Date?
  private let calendar: Calendar

  public init(on date: Date, earliest: Date? = nil, calendar: Calendar = .current) {
    self.earliest = earliest.map(calendar.startOfDay)
    self.calendar = calendar
    day = calendar.startOfDay(for: max(date, earliest ?? date))
  }

  public var month: DateInterval { CalendarScope.month.period(from: day, calendar: calendar) }

  /// Six weeks for every month, so turning the page never changes the picker's height.
  public var weeks: [[Date]] {
    guard let first = CalendarScope.grid(month, calendar: calendar).first else { return [] }

    return (0..<6).map { week in
      (0..<7).compactMap { calendar.date(byAdding: .day, value: week * 7 + $0, to: first) }
    }
  }

  public var canTurnBack: Bool { allows(month.start.addingTimeInterval(-1)) }

  public func allows(_ date: Date) -> Bool { calendar.startOfDay(for: date) >= earliest ?? .distantPast }

  public mutating func go(to date: Date) { day = calendar.startOfDay(for: max(date, earliest ?? date)) }

  public mutating func move(days: Int) {
    if let next = calendar.date(byAdding: .day, value: days, to: day) { go(to: next) }
  }

  public mutating func turn(months: Int) {
    if let next = calendar.date(byAdding: .month, value: months, to: day) { go(to: next) }
  }

  /// The day picked, at the time of day the date already had.
  public func picking(_ date: Date, at time: Date) -> Date {
    let clock = calendar.dateComponents([.hour, .minute, .second], from: time)

    return calendar.date(
      bySettingHour: clock.hour ?? 0, minute: clock.minute ?? 0, second: clock.second ?? 0, of: date) ?? date
  }
}
