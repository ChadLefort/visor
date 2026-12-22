import Testing

@testable import VisorKit

private struct RailCase: Decodable {
  let name: String
  let order: [String]?
  let off: [String]
  let gh: Bool
  let jira: Bool
  let phone: [[String]]
}

@Test func groupsTheRailLikeTheWeb() throws {
  let cases = try sharedFixture("packages/shared/src/navigation/rail.fixtures.json", as: [RailCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let groups = Rail.groups(item.order) { Rail.shown($0, off: item.off, gh: item.gh, jira: item.jira) }

    #expect(groups == item.phone, "\(item.name)")
  }
}

@Test func savesTheRailWithoutPhoneOnlyPlaces() {
  #expect(Rail.saved(Rail.arranged(nil)) == Rail.defaultOrder)
}

@Test func movesRailRowsWithTheUnlistedEntriesAfterThem() {
  let order = ["home", "chats", "hidden", "todos", Rail.divider, "jira"]
  let listed = { (entry: String) in entry != "home" && entry != "hidden" }

  #expect(
    Rail.rebuilt(order, rows: [3, 1, 4, 5], listed: listed)
      == ["home", "todos", "chats", "hidden", Rail.divider, "jira"])
}

@Test func keepsTheRailWhenTheRowsWereNumberedForAnotherOrder() {
  let order = ["chats", "todos", "jira"]

  #expect(Rail.rebuilt(order, rows: [3, 0, 1, 2], listed: { _ in true }) == order)
  #expect(Rail.rebuilt(order, rows: [1, 0], listed: { _ in true }) == order)
}
