import Foundation
import Testing

@testable import VisorKit

@Test func conversationsAreFoundByTitleUnderTheirKeyAndStage() throws {
  let items = SearchItems.conversations(try fixture("dashboard.json"))
  let ticket = try #require(items.first { $0.id == "TEST-428" })
  let chat = try #require(items.first { $0.id.hasPrefix("chat-") })

  #expect(ticket.title == "Fix the login redirect loop")
  #expect(ticket.subtitle == "TEST-428 · Research completed")
  #expect(ticket.synonyms == ["TEST-428", "TEST 428"])
  #expect(ticket.link == .chat("TEST-428"))
  #expect(chat.subtitle.hasPrefix("Chat · "))
}

@Test func archivedConversationsArentFound() throws {
  let open = try demoTicket(["key": "TEST-1"])
  let archived = try demoTicket(["key": "TEST-2", "archivedAt": "2026-11-20T10:00:00.000Z"])

  #expect(SearchItems.conversations(try demoDashboard(tickets: [open, archived])).map(\.id) == ["TEST-1"])
}

@Test func pullRequestsOpenOnGitHubsScreenOncePerPull() throws {
  let items = SearchItems.pullRequests(try fixture("dashboard.json"))
  let pull = try #require(items.first { $0.id == "aperture/test-chambers#132" })

  #expect(pull.title == "Update the footer year")
  #expect(pull.subtitle == "test-chambers#132 · TEST-429")
  #expect(pull.link == .pull(repository: "aperture/test-chambers", number: 132))

  let shared = ["number": 7, "url": "https://github.com/aperture/test-chambers/pull/7"] as [String: Any]
  let elsewhere = ["number": 8, "url": "https://example.invalid/pull/8"] as [String: Any]
  let dashboard = try demoDashboard(tickets: [
    try demoTicket(["key": "TEST-1", "pullRequests": [shared]]),
    try demoTicket(["key": "TEST-2", "pullRequests": [shared, elsewhere]]),
  ])

  #expect(SearchItems.pullRequests(dashboard).map(\.id) == ["aperture/test-chambers#7"])
}

@Test func onlyOpenTodosAreFound() throws {
  let items = SearchItems.todos(try fixture("dashboard.json"))
  let first = try #require(items.first)

  #expect(items.count == 4)
  #expect(first.title == "Review the release notes")
  #expect(first.link == .todos)
  #expect(first.due == ISO8601.date("2026-11-20T19:00:00.000Z"))
}

@Test(arguments: [
  ("TEST-428", "TEST-428"), ("test 428", "TEST-428"), ("Test four 428", nil), ("428", "TEST-428"),
  ("login redirect", "TEST-428"), ("redirect login", "TEST-428"), ("Footer", "TEST-429"),
])
func aSpokenNameFindsItsConversation(_ said: String, _ key: String?) throws {
  let items = SearchItems.conversations(try fixture("dashboard.json"))

  #expect(SearchItems.matching(said, in: items).first?.id == key)
}

@Test func aKeyOutranksATitleThatMentionsIt() throws {
  let items = SearchItems.conversations(try fixture("dashboard.json"))
  let found = SearchItems.matching("TEST-428", in: items).map(\.id)

  #expect(found.first == "TEST-428")
  #expect(SearchItems.matching("  ", in: items).isEmpty)
  #expect(SearchItems.matching("1428", in: items).isEmpty)
}

@Test func spotlightHearsOnlyWhatChanged() throws {
  let items = SearchItems.conversations(try fixture("dashboard.json"))
  let renamed = try demoTicket(["key": items[0].id, "summary": "A new title"])
  let now = [SearchItems.item(renamed)] + items[2...]
  let changes = SearchIndexChanges(from: items, to: Array(now))

  #expect(changes.changed.map(\.title) == ["A new title"])
  #expect(changes.removed.map(\.id) == [items[1].id])
  #expect(SearchIndexChanges(from: items, to: items).isEmpty)
}

@Test func needsYouIsSaidInTheServersOrder() throws {
  let all = try fixture("needs.json", as: Needs.self)

  #expect(all.spoken.short == "16 things need you.")
  #expect(
    all.spoken.full
      == "16 things need you. The first three: Mandatory fun go/no-go at 8:48 PM, Enrichment standup at 9:03 PM, "
      + "and Incident review: delayed payment webhooks at 9:23 PM.")
  #expect(try makeNeeds([]).spoken.full == "Nothing needs you right now.")

  let two = try makeNeeds([
    ["kind": "approval", "title": "Fix the login redirect loop", "ref": "TEST-428", "conversation": "TEST-428"],
    ["kind": "question", "title": "Draft a changelog", "conversation": "chat-1", "detail": "How should I group it?"],
  ])

  #expect(two.spoken.full == "Two things need you: TEST-428 waits for your approval and a chat has a question for you.")
  #expect(
    try makeNeeds([["kind": "blocked", "title": "Banner", "ref": "TEST-431"]]).spoken.full
      == "One thing needs you: TEST-431 is blocked.")
}

@Test func eachKindOfNeedSaysWhatItAsks() throws {
  let rows = try fixture("needs.json", as: Needs.self).rows
  let said = Dictionary(rows.map { ($0.ref ?? $0.conversation ?? $0.title, $0.spoken) }) { first, _ in first }

  #expect(said["Nov 19"] == "Follow up on the mobile screenshots is overdue")
  #expect(said["1:00 PM"] == "Review the release notes is due")
  #expect(said["TEST-431"] == "TEST-431 is blocked")
  #expect(said["TEST-429"] == "TEST-429, finished")
  #expect(said["TEST-415"] == "TEST-415, fix checks")
  #expect(said["TEST-419"] == "TEST-419 needs your review")
}

@Test func approvingIsOfferedOnlyWhereNeedsYouOffersIt() throws {
  let all = try fixture("needs.json", as: Needs.self)

  #expect(all.approval(for: "TEST-428")?.label == "Start Branch")
  #expect(all.approval(for: "TEST-431") == nil)
  #expect(all.approval(for: "TEST-999") == nil)

  let second = try makeNeeds([
    ["kind": "blocked", "title": "Banner", "ref": "TEST-431", "conversation": "TEST-431"],
    [
      "kind": "approval", "title": "Banner", "ref": "TEST-431", "conversation": "TEST-431",
      "actions": [["id": "approve", "label": "Start Review", "primary": true]],
    ],
  ])

  #expect(second.approval(for: "TEST-431")?.label == "Start Review")
}

@Test func aNeedsYouRowOpensWhatItsAbout() throws {
  let rows = try makeNeeds([
    ["kind": "approval", "title": "Banner", "conversation": "TEST-431"],
    ["kind": "event", "title": "Standup", "page": "/calendar"],
    ["kind": "todo", "title": "Release notes", "page": "/todos"],
    ["kind": "review", "title": "Footer"],
    [
      "kind": "approval", "title": "Footer", "conversation": "TEST-999",
      "instance": ["url": "https://other.test", "name": "Other"],
    ],
  ]).rows

  #expect(rows.map(\.link) == [.chat("TEST-431"), .calendar, .todos, nil, .chat("TEST-999")])
  #expect(rows.map(\.localLink) == [.chat("TEST-431"), .calendar, .todos, nil, nil])
}

private struct PageCase: Decodable {
  let name: String
  let row: NeedRow
  let link: String?
}

@Test func aNeedsYouRowOpensThePageTheServerNames() throws {
  let cases = try sharedFixture("apps/app/src/server/needs/row-pages.fixtures.json", as: [PageCase].self)

  for item in cases {
    let expected = item.link.flatMap { URL(string: $0) }.flatMap(DeepLink.init)

    #expect((item.link == nil) == (expected == nil), "\(item.name)")
    #expect(item.row.link == expected, "\(item.name)")
  }

  let linked = try #require(cases.first { $0.row.instance != nil }?.row)

  #expect(linked.instance?.color != nil && linked.instance?.icon != nil)
  #expect(linked.linkedKey == nil)
  #expect(linked.localLink == nil)
}

@Test func aNeedsYouRowCarriesTheMarkTheServerPicked() throws {
  let rows = try sharedFixture("apps/app/src/server/needs/row-pages.fixtures.json", as: [PageCase].self).map(\.row)

  #expect(rows.allSatisfy { ($0.needMark == nil) == ($0.conversation != nil) })
  #expect(rows.contains { $0.needMark == .github } && rows.contains { $0.needMark == .jira })
  #expect(try #require(rows.first { $0.calendar != nil }).needMark == .calendar)
}

@Test func aConversationSaysHowItsDoing() throws {
  #expect(try demoTicket().spokenStatus == "TEST-429 is done. Its pull request is number 132.")
  #expect(try demoTicket(["status": "running"]).spokenStatus == "TEST-429 is working on Babysit (stage 8 of 8).")
  #expect(
    try demoTicket([
      "status": "approval", "stage": "branch",
      "results": [
        ["stage": "research", "outcome": "completed", "summary": "", "recordedAt": "2026-11-21T01:00:00.000Z"]
      ],
    ]).spokenStatus
      == "TEST-429 finished Research and waits for you to approve Branch.")
  #expect(
    try demoTicket(["status": "blocked", "blocker": "Tests need a database"]).spokenStatus
      == "TEST-429 is blocked in Babysit: Tests need a database")
  #expect(
    try demoTicket(["status": "waiting", "question": "Which branch?"]).spokenStatus == "TEST-429 asked: Which branch?")
  #expect(
    try demoTicket(["kind": "chat", "status": "waiting", "question": NSNull()]).spokenStatus
      == "The chat is waiting for your reply.")
}

@Test func aRunWithoutATicketGoesByItsTitleNotItsId() throws {
  let run = try demoTicket([
    "key": "task-0b9e3c1a-5d4f-4a2b-8c6d-0123456789ab", "source": "local", "status": "running",
  ])

  #expect(run.shownKey == nil)
  #expect(run.spokenStatus == "The run is working on Babysit (stage 8 of 8).")
  #expect(try demoTicket().shownKey == "TEST-429")
}

@Test func aStartedChatBecomesASearchItemForShortcuts() throws {
  let started = StartedChat(key: "chat-42", summary: "Check the footer year")
  let item = SearchItems.started(started)

  #expect(item.kind == .conversation)
  #expect(item.id == "chat-42")
  #expect(item.title == "Check the footer year")
  #expect(item.subtitle == "Chat · Working")
  #expect(item.link == .chat("chat-42"))
  #expect(item.due == nil)
}

@Test func aNeedRowFallsBackToASearchItemForShortcuts() throws {
  let rows = try makeNeeds([
    [
      "kind": "approval",
      "title": "Fix the login redirect loop",
      "ref": "TEST-428",
      "detail": "Research completed",
      "conversation": "TEST-428",
    ]
  ]).rows
  let row = try #require(rows.first)
  let item = SearchItems.needConversation(row, key: "TEST-428")

  #expect(item.id == "TEST-428")
  #expect(item.title == "Fix the login redirect loop")
  #expect(item.subtitle == "TEST-428 · Research completed")
  #expect(item.synonyms == ["TEST-428", "TEST 428"])
  #expect(item.link == .chat("TEST-428"))
}
