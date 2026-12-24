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
  let titles = { (now: Date) in
    HomeToday(dashboard, kept: false, trouble: nil, calendars: [], now: now).events.map(\.title)
  }

  #expect(titles(noon) == ["Portal test"])
  #expect(titles(tomorrow) == ["Cake"])
}

@Test func anEmptyDayIsOnlyFreeOnceEveryCalendarIsRead() throws {
  let free = try home(#"{"events":[],"home":[]}"#)
  let reading = try home(#"{"events":[],"home":[],"reading":true}"#)
  let failed = try home(#"{"events":[],"home":[],"homeError":"Home Assistant didn't answer."}"#)

  func today(_ dashboard: Dashboard?, kept: Bool = false, trouble: String? = nil) -> HomeToday {
    HomeToday(dashboard, kept: kept, trouble: trouble, calendars: [])
  }

  #expect(today(free) == .events([]))
  #expect(today(free, trouble: "No VPN") == .events([]))
  #expect(today(reading) == .reading)
  #expect(today(failed) == .unreadable("Home Assistant didn't answer."))
  #expect(today(free, kept: true) == .reading)
  #expect(today(free, kept: true, trouble: "No VPN") == .unreadable("No VPN"))
  #expect(today(nil) == .reading)
  #expect(today(nil, trouble: "No VPN") == .unreadable("No VPN"))
}
