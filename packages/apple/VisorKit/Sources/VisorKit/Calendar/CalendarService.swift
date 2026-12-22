import Foundation

public enum CalendarService {
  public static let root = QueryKey("calendar")

  private static func window(_ start: Date, _ end: Date) -> [String] {
    [start.ISO8601Format(), end.ISO8601Format()]
  }

  public static let calendars = Query<CalendarList>.get(
    root.appending("calendars"), "/api/calendar/calendars", fresh: Contract.shared.queryTiming.lookups.fresh)

  public static func sources(from start: Date, to end: Date) -> Query<CalendarSources> {
    .get(
      QueryKey(root.parts + ["sources"] + window(start, end)), CalendarSources.path(from: start, to: end),
      every: Contract.shared.queryTiming.calendarEvents.every)
  }

  public static func planned(from start: Date, to end: Date) -> Query<[PlannedItem]> {
    .get(
      QueryKey(root.parts + ["planned"] + window(start, end)),
      CalendarSources.rangePath("/api/calendar/planned", from: start, to: end))
  }
}
