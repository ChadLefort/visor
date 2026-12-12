import Foundation
import Testing

@testable import VisorKit

private struct ConversationFilterCases: Decodable {
  struct Item: Decodable {
    struct Linked: Decodable {
      let key: String
      let summary: String
    }

    let key: String
    let kind: String
    let source: String
    let status: String
    let origin: String?
    let linkedTicket: Linked?
  }

  struct Case: Decodable {
    let chosen: [String]
    let keys: [String]
  }

  let chats: [Item]
  let cases: [Case]
}

@Test func filtersConversationsAsTheWebDoes() throws {
  let fixtures: ConversationFilterCases = try sharedFixture("apps/app/src/web/chats/search/chat-filters.fixtures.json")
  let items = try fixtures.chats.map { item in
    try demoTicket([
      "key": item.key, "kind": item.kind, "source": item.source, "status": item.status,
      "origin": item.origin ?? NSNull(), "pullRequest": NSNull(),
      "linkedTicket": item.linkedTicket.map { ["key": $0.key, "summary": $0.summary] } ?? NSNull(),
    ])
  }

  for item in fixtures.cases {
    let chosen = Set(ConversationFilter.work.filter { item.chosen.contains($0.id) })

    #expect(chosen.count == item.chosen.count)
    #expect(items.filter { chosen.keeps($0, waiting: []) }.map(\.key) == item.keys, "\(item.chosen)")
  }
}

@Test func needsYouKeepsWhatWaitsOnYou() throws {
  let attention = try #require(ConversationFilter.work.first { $0.id == "attention" })
  let item = try demoTicket(["key": "waits"])

  #expect(attention.keeps(item, waiting: ["waits"]))
  #expect(!attention.keeps(item, waiting: ["other"]))
}
