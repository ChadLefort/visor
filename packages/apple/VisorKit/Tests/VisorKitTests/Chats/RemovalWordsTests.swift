import Testing

@testable import VisorKit

private struct RemovalCases: Decodable {
  struct Case: Decodable {
    let tickets: [[String: String]]
    let note: String
  }

  let cases: [Case]
}

@Test func theRemovalDialogSaysWhatGoesAsTheWebDoes() throws {
  let fixtures: RemovalCases = try sharedFixture("packages/shared/src/chats/removal.fixtures.json")

  for item in fixtures.cases { #expect(try RemovalWords.outcome(item.tickets.map { try demoTicket($0) }) == item.note) }
}
