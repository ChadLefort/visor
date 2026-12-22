import Foundation

public struct CalendarDays: Equatable, Sendable {
  private let byDay: [Date: [Occurrence]]
  private let calendar: Calendar
  private let version = UUID()

  public init(_ events: [Occurrence] = [], calendar: Calendar = .current) {
    var byDay: [Date: [Occurrence]] = [:]

    for event in events {
      if let planned = event.day {
        byDay[calendar.startOfDay(for: planned), default: []].append(event)
        continue
      }

      var day = calendar.startOfDay(for: event.start)

      repeat {
        if event.on(day, calendar: calendar) { byDay[day, default: []].append(event) }

        guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }

        day = next
      } while day < event.end
    }

    self.byDay = byDay
    self.calendar = calendar
  }

  public func on(_ day: Date) -> [Occurrence] { byDay[calendar.startOfDay(for: day)] ?? [] }

  public var busy: Set<Date> { Set(byDay.keys) }

  public static func == (lhs: CalendarDays, rhs: CalendarDays) -> Bool { lhs.version == rhs.version }
}
