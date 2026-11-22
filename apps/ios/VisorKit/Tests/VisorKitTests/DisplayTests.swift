import Foundation
import Testing

@testable import VisorKit

@Test func showsATimeTodayAndTheDayOtherwise() throws {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = try #require(TimeZone(identifier: "UTC"))
  let locale = Locale(identifier: "en_GB")
  let now = try #require(ISO8601.date("2026-11-24T08:00:00Z"))
  let weekday = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone).weekday(.wide)
  let at = { (iso: String) in
    DayTime.text(try #require(ISO8601.date(iso)), otherwise: weekday, calendar: calendar, now: now)
  }

  #expect(try at("2026-11-24T21:05:00Z") == "21:05")
  #expect(try at("2026-11-25T09:00:00Z") == "Wednesday")
}

@Test func namesARunsKeyAndStageButNotAChats() throws {
  #expect(try demoTicket().runningDetail == "TEST-429 · Babysit")
  #expect(try demoTicket(["kind": "chat"]).runningDetail == "")
  #expect(try demoTicket(["kind": "chat", "linkedTicket": ["key": "TEST-428"]]).runningDetail == "TEST-428")
}
