import Testing

@testable import VisorKit

private struct Host: Equatable {
  let name: String
  var reach: (online: Bool, sessions: Int)?

  static func == (lhs: Host, rhs: Host) -> Bool { lhs.name == rhs.name }
}

private let hosts = [
  Host(name: "shown"), Host(name: "glados", reach: (true, 2)), Host(name: "idle", reach: (true, 0)),
  Host(name: "cake", reach: (false, 0)),
]

private func shown(_ chosen: Set<RexHostFilter>) -> [String] {
  RexHostFilter.shown(hosts, chosen: chosen, reach: \.reach).map(\.name)
}

@Test func onlyThisInstanceKeepsTheShownVisorAlone() {
  #expect(shown([.shownOnly]) == ["shown"])
  #expect(shown([.shownOnly, .online]) == ["shown"])
}

@Test func noFilterKeepsEveryMachine() {
  #expect(shown([]) == ["shown", "glados", "idle", "cake"])
}

@Test func filtersKeepTheMachinesThatPassEveryOne() {
  #expect(shown([.online]) == ["shown", "glados", "idle"])
  #expect(shown([.sessions]) == ["shown", "glados"])
  #expect(shown([.online, .sessions]) == ["shown", "glados"])
}

@Test func keepsTheChosenFiltersAndDropsOnesItDoesntKnow() {
  let stored = RexHostFilter.stored([.sessions, .online])

  #expect(stored == "online\nsessions")
  #expect(RexHostFilter.read(stored) == [.online, .sessions])
  #expect(RexHostFilter.read("shownOnly\nretired") == [.shownOnly])
  #expect(RexHostFilter.read("").isEmpty)
}
