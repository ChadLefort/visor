import Foundation
import Testing

@testable import VisorKit

private struct ChatFilterCases: Decodable {
  struct Chat: Decodable {
    struct Linked: Decodable {
      let key: String
      let summary: String
    }

    let key: String
    let kind: String
    let status: String
    let origin: String?
    let linkedTicket: Linked?
  }

  struct Case: Decodable {
    let chosen: [String]
    let keys: [String]
  }

  let chats: [Chat]
  let cases: [Case]
}

@Test func filtersChatsAsTheWebDoes() throws {
  let fixtures: ChatFilterCases = try sharedFixture("apps/app/src/web/chats/search/chat-filters.fixtures.json")
  let items = try fixtures.chats.map { chat in
    try demoTicket([
      "key": chat.key, "kind": chat.kind, "status": chat.status, "origin": chat.origin ?? NSNull(),
      "pullRequest": NSNull(),
      "linkedTicket": chat.linkedTicket.map { ["key": $0.key, "summary": $0.summary] } ?? NSNull(),
    ])
  }

  for item in fixtures.cases {
    let chosen = Set(item.chosen.compactMap(ChatFilter.named))

    #expect(chosen.count == item.chosen.count)
    #expect(ChatFilter.apply(chosen, to: items).map(\.key) == item.keys, "\(item.chosen)")
  }
}
