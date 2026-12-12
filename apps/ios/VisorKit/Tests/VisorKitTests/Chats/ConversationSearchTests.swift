import Foundation
import Testing

@testable import VisorKit

private struct ConversationSearchCases: Decodable {
  struct Project: Decodable {
    let path: String
    let name: String
  }

  struct Linked: Decodable {
    let key: String
    let summary: String
  }

  struct Item: Decodable {
    let key: String
    let summary: String
    let repository: String?
    let branch: String?
    let linkedTicket: Linked?
    let linkedTickets: [Linked]?
  }

  struct Case: Decodable {
    let query: String
    let keys: [String]
  }

  let projects: [Project]
  let items: [Item]
  let cases: [Case]
}

@Test func searchesConversationsAsTheWebDoes() throws {
  let fixtures: ConversationSearchCases = try sharedFixture(
    "packages/shared/src/chats/conversation-search.fixtures.json")
  let names = Dictionary(uniqueKeysWithValues: fixtures.projects.map { ($0.path, $0.name) })
  let linked = { (ticket: ConversationSearchCases.Linked) in ["key": ticket.key, "summary": ticket.summary] }
  let items = try fixtures.items.map { item in
    try demoTicket([
      "key": item.key, "summary": item.summary, "repository": item.repository ?? NSNull(),
      "branch": item.branch ?? NSNull(), "linkedTicket": item.linkedTicket.map(linked) ?? NSNull(),
      "linkedTickets": item.linkedTickets?.map(linked) ?? NSNull(),
    ])
  }

  for item in fixtures.cases {
    #expect(items.filter { $0.matches(item.query) { names[$0] } }.map(\.key) == item.keys, "\(item.query)")
  }
}
