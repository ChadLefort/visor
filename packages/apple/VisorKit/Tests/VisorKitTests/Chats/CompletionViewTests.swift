import Foundation
import Testing

@testable import VisorKit

private struct CompletionViewCases: Decodable {
  struct Conversation: Decodable {
    let key: String
    let kind: String
    let status: String
    let completion: String
    let question: String?
    let runsWaiting: [[String: String]]?
  }

  struct Case: Decodable {
    let name: String
    let view: CompletionView
    let waiting: [String]
    let unseen: [String]
  }

  let conversations: [Conversation]
  let cases: [Case]
}

private func needs(for items: [Ticket]) throws -> Needs {
  let rows = items.map {
    ["id": $0.key, "kind": "other", "title": $0.summary, "detail": "Finished", "conversation": $0.key, "actions": []]
  }

  return try JSONDecoder().decode(
    Needs.self, from: JSONSerialization.data(withJSONObject: ["rows": rows, "loading": false]))
}

@Test func aSeenResponseLeavesNeedsYouAsTheWebDoes() throws {
  let fixtures: CompletionViewCases = try sharedFixture("packages/shared/src/home/completion-views.fixtures.json")
  let conversations = try fixtures.conversations.map { item in
    try demoTicket([
      "key": item.key, "kind": item.kind, "status": item.status, "unseenCompletion": true,
      "completion": ["id": item.completion, "at": "2026-01-02T00:00:00Z"], "question": item.question ?? NSNull(),
      "runsWaiting": item.runsWaiting ?? NSNull(),
    ])
  }
  let dashboard = try demoDashboard(tickets: conversations.filter { !$0.isChat }, chats: conversations.filter(\.isChat))
  let listed = try needs(for: conversations)

  for item in fixtures.cases {
    let viewed = dashboard.viewing(item.view)

    #expect(
      listed.viewing(item.view, of: dashboard.conversation(item.view.key)).rows.compactMap(\.conversation).sorted()
        == item.waiting, "\(item.name)")
    #expect(
      viewed.conversations.filter { $0.unseenCompletion == true }.map(\.key).sorted() == item.unseen, "\(item.name)")
  }
}

@MainActor private func seenStore(answering viewed: Bool) throws -> QueryStore {
  StubProtocol.handler = nil
  StubProtocol.answer = (200, [:], #"{"key":"chat-1","completion":"answer-1","viewed":\#(viewed)}"#)

  let chat = try demoTicket([
    "key": "chat-1", "kind": "chat", "status": "waiting", "unseenCompletion": true,
    "completion": ["id": "answer-1", "at": "2026-01-02T00:00:00Z"],
  ])
  let client = VisorClient(
    server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
    configuration: stubConfiguration())
  let store = QueryStore(client: client, disk: nil)

  store.set(ChatsService.dashboard, try demoDashboard(chats: [chat]))
  store.set(NeedsService.needs, try needs(for: [chat]))

  return store
}

extension StubbedNetworkTests {
  @MainActor @Test func markingSeenShowsTheAnswerAtOnce() async throws {
    let store = try seenStore(answering: true)
    let view = try await store.mutate(ChatsService.markSeen("chat-1", completion: "answer-1"))

    #expect(view.viewed)
    #expect(StubProtocol.seen?.url?.path == "/api/conversations/seen")
    #expect(store[NeedsService.needs].value?.rows.isEmpty == true)
    #expect(store[ChatsService.dashboard].value?.conversation("chat-1")?.unseenCompletion == nil)
  }
}

extension StubbedNetworkTests {
  @MainActor @Test func anAnswerTheServerKeepsUnreadReturnsToNeedsYou() async throws {
    let store = try seenStore(answering: false)

    await #expect(throws: VisorError.self) {
      try await store.mutate(ChatsService.markSeen("chat-1", completion: "answer-1"))
    }
    #expect(store[NeedsService.needs].value?.rows.map(\.conversation) == ["chat-1"])
    #expect(store[ChatsService.dashboard].value?.conversation("chat-1")?.unseenCompletion == true)
  }
}

@MainActor private func linkedStore(answering viewed: Bool) throws -> (QueryStore, NeedRow) {
  let store = try seenStore(answering: viewed)
  let needs = try JSONDecoder().decode(
    Needs.self,
    from: Data(
      #"""
      {"rows":[{"id":"studio:chat-1","kind":"other","title":"Release","detail":"Finished","linkedKey":"chat-1",
        "instance":{"url":"https://studio.aperture.example","name":"Studio"},"completion":"answer-1","actions":[]}],
        "loading":false}
      """#.utf8))

  store.set(NeedsService.needs, needs)

  return (store, try #require(needs.rows.first))
}

@MainActor private func studio() throws -> VisorClient {
  VisorClient(
    server: Server(origin: try #require(URL(string: "https://studio.aperture.example"))), cookie: nil,
    configuration: stubConfiguration())
}

extension StubbedNetworkTests {
  @MainActor @Test func openingALinkedRowTakesItOutBeforeItsInstanceAnswers() async throws {
    let (store, row) = try linkedStore(answering: true)
    var shownWhileAsking: Int?

    _ = try await store.mutate(
      ChatsService.markSeen(row, completion: "answer-1") {
        shownWhileAsking = store[NeedsService.needs].value?.rows.count

        return try studio()
      })

    #expect(shownWhileAsking == 0)
    #expect(StubProtocol.seen?.url?.host() == "studio.aperture.example")
    #expect(store[NeedsService.needs].value?.rows.isEmpty == true)
  }

  @MainActor @Test func aLinkedRowReturnsWhenItsInstanceKeepsTheAnswerUnread() async throws {
    let (store, row) = try linkedStore(answering: false)

    await #expect(throws: VisorError.self) {
      try await store.mutate(ChatsService.markSeen(row, completion: "answer-1") { try studio() })
    }
    #expect(store[NeedsService.needs].value?.rows.map(\.id) == ["studio:chat-1"])
  }
}
