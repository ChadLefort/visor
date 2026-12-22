import Foundation
import Testing

@testable import VisorKit

private struct RemoveRunsCases: Decodable {
  struct Conversation: Decodable {
    struct Key: Decodable { let key: String }

    let key: String
    let runOf: Key?
    let archivedAt: String?
    let runs: [Key]?
  }

  struct Case: Decodable {
    let key: String
    let takesRuns: Bool
  }

  let conversations: [Conversation]
  let cases: [Case]
}

@Test func removeOffersToTakeRunsAsTheWebDoes() throws {
  let fixtures: RemoveRunsCases = try sharedFixture("packages/shared/src/chats/remove-runs.fixtures.json")
  let conversations = try fixtures.conversations.map { item in
    try demoTicket([
      "key": item.key, "runOf": item.runOf.map { ["key": $0.key] } ?? NSNull(),
      "archivedAt": item.archivedAt ?? NSNull(),
      "runs": item.runs.map { $0.map { ["key": $0.key, "title": $0.key, "state": "working"] } } ?? NSNull(),
    ])
  }

  for item in fixtures.cases {
    let ticket = try #require(conversations.first { $0.key == item.key })

    #expect(ticket.removeTakesRuns(among: conversations) == item.takesRuns, "\(item.key)")
  }
}
