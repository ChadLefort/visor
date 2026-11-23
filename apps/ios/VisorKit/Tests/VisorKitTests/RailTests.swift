import Testing

@testable import VisorKit

private struct RailCase: Decodable {
  let name: String
  let order: [String]?
  let off: [String]
  let gh: Bool
  let jira: Bool
  /// The groups with the phone's own places, which the web leaves out.
  let phone: [[String]]
}

@Test func groupsTheRailLikeTheWeb() throws {
  let cases = try sharedFixture("packages/shared/src/rail.fixtures.json", as: [RailCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let groups = Rail.groups(item.order) { Rail.shown($0, off: item.off, gh: item.gh, jira: item.jira) }

    #expect(groups == item.phone, "\(item.name)")
  }
}
