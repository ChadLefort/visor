import Foundation

public enum HomeToday: Sendable, Equatable {
  case reading
  case unreadable(String)
  case events([Occurrence])

  /// `kept` is a dashboard saved by an earlier launch, whose empty day may be another day's. `trouble` is why Visor
  /// can't be reached.
  public init(
    _ dashboard: Dashboard?, kept: Bool, trouble: String?, calendars: [CalendarInfo], now: Date = .now
  ) {
    let upcoming = dashboard?.upcoming
    let left = (upcoming.map { Occurrence.all($0, calendars: calendars) } ?? [])
      .filter { $0.on(now) && ($0.allDay || $0.end > now) }

    self =
      if !left.isEmpty {
        .events(left)
      } else if let problem = upcoming?.homeError ?? upcoming?.googleError {
        .unreadable(problem)
      } else if dashboard == nil || kept || upcoming?.reading == true {
        trouble.map(Self.unreadable) ?? .reading
      } else {
        .events([])
      }
  }

  public var events: [Occurrence] {
    guard case .events(let events) = self else { return [] }

    return events
  }
}
