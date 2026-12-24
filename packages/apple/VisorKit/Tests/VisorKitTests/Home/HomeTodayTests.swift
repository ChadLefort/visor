import Foundation
import Testing

@testable import VisorKit

private func home(_ upcoming: String) throws -> Dashboard {
  try JSONDecoder().decode(
    Dashboard.self, from: Data(#"{"archivedCount":0,"tickets":[],"upcoming":\#(upcoming)}"#.utf8))
}

private func event(_ title: String, from start: Date, to end: Date) -> String {
  #"""
  {"id":"\#(title)","title":"\#(title)","body":"","revision":1,
   "time":{"kind":"timed","start":"\#(start.ISO8601Format())","end":"\#(end.ISO8601Format())"}}
  """#
}

@Test func todayListsWhatIsLeftOfTheDayAndFollowsTheClock() throws {
  let noon = Calendar.current.startOfDay(for: .now).addingTimeInterval(12 * 3600)
  let tomorrow = try #require(Calendar.current.date(byAdding: .day, value: 1, to: noon))
  let events = [
    event("Breakfast", from: noon.addingTimeInterval(-7200), to: noon.addingTimeInterval(-3600)),
    event("Portal test", from: noon.addingTimeInterval(3600), to: noon.addingTimeInterval(7200)),
    event("Cake", from: tomorrow, to: tomorrow.addingTimeInterval(3600)),
  ]
  let dashboard = try home(#"{"events":[\#(events.joined(separator: ","))],"home":[]}"#)

  #expect(dashboard.today(calendars: [], now: noon)?.map(\.title) == ["Portal test"])
  #expect(dashboard.today(calendars: [], now: tomorrow)?.map(\.title) == ["Cake"])
}

@Test func anEmptyDayIsOnlyFreeOnceEveryCalendarIsRead() throws {
  #expect(try home(#"{"events":[],"home":[],"reading":true}"#).today(calendars: []) == nil)
  #expect(try home(#"{"events":[],"home":[]}"#).today(calendars: []) == [])
}
