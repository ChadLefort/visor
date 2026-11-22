import Foundation
import Testing

@testable import VisorKit

private struct GroupCases: Decodable {
  struct Group: Decodable, Equatable {
    let name: String
    let ids: [String]
  }

  // The app builds what a place offers and what was found; the fixture writes them as the web's.
  struct Offer: Decodable {
    var work, pulls, events, projects, web: Bool?
    var todos: [LinkTodo]?
    var chats: [LinkChat]?

    var offer: LinkOffer {
      LinkOffer(
        work: work ?? false, pulls: pulls ?? true, events: events ?? false, projects: projects ?? false,
        web: web ?? false, todos: todos, chats: chats)
    }
  }

  struct Found: Decodable {
    let tickets: [TicketResult]
    let pulls: [PullResult]
    let events: [PlanningEvent]
    let projects: [Project]

    var found: FoundLinks { FoundLinks(tickets: tickets, pulls: pulls, events: events, projects: projects) }
  }

  struct Case: Decodable {
    let name: String
    let offer: Offer
    let query: String
    let found: Found
    let prompt: String
    let groups: [Group]
  }

  let cases: [Case]
}

@Test func groupsWhatALinkSearchFindsLikeTypeScript() throws {
  let fixtures = try sharedFixture("apps/app/src/web/link-picker/link-picker.fixtures.json", as: GroupCases.self)

  try #require(!fixtures.cases.isEmpty)

  for item in fixtures.cases {
    let groups = LinkGroup.all(item.offer.offer, query: item.query, found: item.found.found)

    #expect(groups.map { GroupCases.Group(name: $0.name, ids: $0.items.map(\.id)) } == item.groups, "\(item.name)")
    #expect(item.offer.offer.prompt == item.prompt, "\(item.name)")
  }
}

private let chat = LinkChoice.chat(
  try! JSONDecoder().decode(
    LinkChat.self, from: Data(#"{"key":"TEST-1","summary":"One","updatedAt":"2030-04-15T12:00:00.000Z"}"#.utf8)))
private let project = LinkChoice.project(
  try! JSONDecoder().decode(Project.self, from: Data(#"{"path":"/repos/visor","name":"visor"}"#.utf8)))
private let site = LinkChoice.project(
  try! JSONDecoder().decode(Project.self, from: Data(#"{"path":"/repos/site","name":"site"}"#.utf8)))

@Test func aTapLinksOrTakesOffAndASingleKindSwapsItsOne() {
  let rules = LinkRules(linked: ["project:/repos/site", "chat:TEST-1"], single: [.project])

  #expect(rules.tapped(chat) == ["project:/repos/site"])
  #expect(rules.tapped(project) == ["project:/repos/visor", "chat:TEST-1"])
  #expect(rules.tapped(site) == ["chat:TEST-1"])
}

@Test func lockedRowsAndMoreOfAFullKindCantBePicked() {
  let rules = LinkRules(
    linked: ["chat:TEST-1", "project:/repos/site"], locked: ["project:/repos/site"], full: [.chat, .project])

  #expect(!rules.isDisabled(chat))
  #expect(rules.isDisabled(site))
  #expect(rules.isDisabled(project))
}

@Test func aKindIsFullOnceItHoldsWhatTheServerKeeps() {
  let limit = ServerLimits.server.links

  #expect(LinkRules.full([.todo: limit, .chat: limit - 1, .url: limit + 1]) == [.todo, .url])
}

@Test func aChatSaysWhereItWorks() throws {
  let decode = { (json: String) in try JSONDecoder().decode(LinkChat.self, from: Data(json.utf8)) }

  #expect(try decode(#"{"key":"a","summary":"A","repository":"/repos/visor","updatedAt":""}"#).place == "visor")
  #expect(try decode(#"{"key":"b","summary":"B","updatedAt":""}"#).place == "General chat")
}

@Test func onlyTheRunJiraStartedStaysLinkedToItsIssue() throws {
  #expect(try demoTicket(["source": "jira", "key": "TEST-7"]).isRun(of: "TEST-7"))
  #expect(try !demoTicket(["source": "jira", "key": "TEST-7"]).isRun(of: "TEST-8"))
  #expect(try !demoTicket(["source": "local", "key": "TEST-7"]).isRun(of: "TEST-7"))
}

@Test func conversationsListNewestFirst() throws {
  let old = try demoTicket(["key": "old", "updatedAt": "2030-04-14T12:00:00.000Z"])
  let new = try demoTicket(["key": "new", "updatedAt": "2030-04-15T12:00:00.000Z"])

  #expect([old, new].newestFirst.map(\.key) == ["new", "old"])
}

@Test func searchesOnlyOnceAFewLettersAreTyped() {
  #expect(LinkSearch.term(" a ").isEmpty)
  #expect(LinkSearch.term(" cart ") == "cart")
  #expect(LinkSearch.ticketsPath("") == "/api/jira/issues/board")
  #expect(LinkSearch.ticketsPath("saved carts") == "/api/jira/issues/search?q=saved%20carts")
}

@Test func findsEveryPullRequestATypedKeyNamesInAnyCase() {
  #expect(LinkSearch.pulls("") == .mine)
  #expect(LinkSearch.pulls("test-412") == .ticket("TEST-412"))
  #expect(LinkSearch.pulls("test-412").path == "/api/github/tickets/TEST-412/pulls")
  #expect(LinkSearch.pulls("test-412").limit == .max)
  #expect(LinkSearch.pulls("carts") == .search("carts"))
  #expect(LinkSearch.pulls("carts").limit == LinkGroup.suggested)
}

@Test func listsVisorsOwnEventsNearestToNowFirst() throws {
  let json = """
    {"events":[
    {"id":"far","title":"Far","body":"","time":{"kind":"timed","start":"2030-05-01T09:00:00.000Z","end":"2030-05-01T10:00:00.000Z","timeZone":"UTC"},"revision":1},
    {"id":"near","title":"Near","body":"","time":{"kind":"all-day","startDate":"2030-04-16","endDate":"2030-04-17"},"revision":1},
    {"id":"past","title":"Past","body":"","time":{"kind":"timed","start":"2030-04-10T09:00:00.000Z","end":"2030-04-10T10:00:00.000Z","timeZone":"UTC"},"revision":1}
    ],"home":[]}
    """
  let sources = try JSONDecoder().decode(CalendarSources.self, from: Data(json.utf8))
  let now = try #require(ISO8601.date("2030-04-15T12:00:00.000Z"))
  let events = LinkSearch.nearest(sources, to: now)

  #expect(events.map(\.id) == ["near", "past", "far"])
  #expect(events[0].allDay && events[0].start == "2030-04-16" && events[0].timeZone == "UTC")
}

@Test func checksAPastedPullRequestAsTheServerDoes() throws {
  let parts = try #require(PullRequestURL.parts("https://github.com/acme/bookshop/pull/12"))

  #expect(parts.owner == "acme" && parts.name == "bookshop" && parts.number == 12)
  #expect(PullRequestURL.parts("https://github.com/acme/bookshop/pull/12/files") == nil)
}

private func body(_ value: some Encodable) throws -> JSONValue {
  try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value))
}

@Test func changesAChatsLinksOneAtATime() throws {
  let limit = ServerLimits.server.ticketSummary
  let long = String(repeating: "a", count: limit + 20)

  #expect(
    try body(ChatLinkChange.ticket(key: "TEST-1", summary: long, set: true))
      == .object([
        "linkedTickets": .array([.object(["key": .string("TEST-1"), "summary": .string(String(long.prefix(limit)))])])
      ]))
  #expect(
    try body(ChatLinkChange.ticket(key: "TEST-1", summary: "", set: true))
      == .object(["linkedTickets": .array([.object(["key": .string("TEST-1")])])]))
  #expect(
    try body(ChatLinkChange.ticket(key: "TEST-1", summary: nil, set: false))
      == .object(["unlinkTicket": .string("TEST-1")]))
  #expect(try body(ChatLinkChange.pull(url: "u", set: true)) == .object(["pullRequest": .string("u")]))
  #expect(try body(ChatLinkChange.pull(url: "u", set: false)) == .object(["unlinkPullRequest": .string("u")]))
}

@Test func startsAChatWithTheFirstOfEachLinkWhereOlderVisorsReadIt() throws {
  #expect(NewChatLinks(tickets: [], pulls: []) == nil)

  let links = try #require(NewChatLinks(tickets: [("TEST-1", "One"), ("TEST-2", nil)], pulls: ["a", "b"]))

  #expect(
    try body(links)
      == .object([
        "linkedTicket": .object(["key": .string("TEST-1"), "summary": .string("One")]),
        "linkedTickets": .array([.object(["key": .string("TEST-2")])]), "pullRequest": .string("a"),
        "pullRequests": .array([.string("b")]),
      ]))
}
