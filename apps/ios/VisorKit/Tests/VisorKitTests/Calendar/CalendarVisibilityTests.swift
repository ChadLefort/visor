import Foundation
import Testing

@testable import VisorKit

private let listed = """
  {"calendars":[
  {"key":"google:agent","name":"Agent","source":"google","writable":true,"hidden":false},
  {"key":"pi","name":"Visor","source":"pi","writable":true,"hidden":false},
  {"key":"home-assistant:calendar.work","name":"Work","source":"home-assistant","writable":false,"hidden":false},
  {"key":"home-assistant:calendar.on_call","name":"On-call","source":"home-assistant","writable":false,"hidden":true},
  {"key":"google:owner","name":"Owner","source":"google","writable":false,"hidden":false}],
  "newEvents":"google:agent","errors":["Home Assistant didn't answer"]}
  """

private func list(_ json: String = listed) throws -> CalendarList {
  try JSONDecoder().decode(CalendarList.self, from: Data(json.utf8))
}

@Test func settingsGroupCalendarsBySourceInTheServersOrder() throws {
  let groups = try list().groups

  #expect(groups.map(\.source) == CalendarSourceRule.all)
  #expect(groups.map(\.source.id) == ["pi", "home-assistant", "google"])
  #expect(groups.last?.calendars.map(\.key) == ["google:agent", "google:owner"])

  let visorOnly = try list(
    #"{"calendars":[{"key":"pi","name":"Visor","source":"pi","writable":true,"hidden":false}],"newEvents":"pi","errors":[]}"#
  )

  #expect(visorOnly.groups.map(\.source.id) == ["pi"])
}

@Test func showingOrHidingACalendarKeepsTheOthers() {
  let hidden = ["google", "home-assistant:calendar.work"]

  #expect(CalendarList.hidden(hidden, key: "pi", shown: false) == hidden + ["pi"])
  #expect(CalendarList.hidden(hidden, key: "google", shown: false) == hidden)
  #expect(CalendarList.hidden(hidden, key: "google", shown: true) == ["home-assistant:calendar.work"])
  #expect(CalendarList.hidden(hidden, key: "pi", shown: true) == hidden)
}

@Test func newEventsCanGoOnlyToAWritableCalendarWhoseSourceIsShown() throws {
  let calendars = try list()

  #expect(calendars.newEventChoices(hidden: []).map(\.key) == ["google:agent", "pi"])
  #expect(calendars.newEventChoices(hidden: ["google"]).map(\.key) == ["pi"])
  #expect(calendars.newEventChoices(hidden: ["google:owner"]).map(\.key) == ["google:agent", "pi"])
}

@Test func theCalendarListCarriesTheSourcesThatFailed() throws {
  #expect(try list().errors == ["Home Assistant didn't answer"])
  #expect(try list().newEvents == "google:agent")
}
