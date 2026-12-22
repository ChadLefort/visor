import Foundation
import Testing

@testable import VisorKit

private func todo(_ fields: String) throws -> OwnerTodo {
  let json = """
    {"id":"t1","title":"Old","notes":"","revision":4,"createdAt":"2026-11-01T00:00:00Z",
    "updatedAt":"2026-11-01T00:00:00Z"\(fields)}
    """

  return try JSONDecoder().decode(OwnerTodo.self, from: Data(json.utf8))
}

@Test func anEditSendsBackWhatThePhoneDoesntChange() throws {
  let linked = try todo(
    #","conversationKeys":["TEST-1"],"urls":["https://example.com"],"ticket":"AP-1","project":"/work/app","start":{"mode":"agent"}"#
  )
  let body = linked.edit(title: "  New title ", notes: "Notes", due: nil)

  #expect(body["title"] == .string("New title"))
  #expect(body["revision"] == .number(4))
  #expect(body["conversationKeys"] == .array([.string("TEST-1")]))
  #expect(body["urls"] == .array([.string("https://example.com")]))
  #expect(body["ticket"] == .string("AP-1"))
  #expect(body["project"] == .string("/work/app"))
  #expect(body["start"] == .object(["mode": .string("agent")]))
  #expect(body["dueAt"] == nil)
}

@Test func aRepeatingTodoKeepsItsScheduleOnlyWithADate() throws {
  let repeating = try todo(
    #","dueAt":"2026-11-21T09:00:00Z","timeZone":"Europe/Paris","repeat":{"every":"day"}"#)
  let due = Date(timeIntervalSince1970: 1_800_000_000)
  let dated = repeating.edit(title: "Old", notes: "", due: due, zone: .gmt)

  #expect(dated["repeat"] == .object(["every": .string("day")]))
  #expect(dated["timeZone"] == .string("Europe/Paris"))
  #expect(dated["dueAt"] == .string(ISO8601.string(due)))
  #expect(repeating.edit(title: "Old", notes: "", due: nil)["repeat"] == nil)
}

@Test func anEditSetsTheLinksAsPicked() throws {
  let linked = try todo(#","conversationKeys":["TEST-1"],"ticket":"TEST-2","project":"/repos/visor""#)
  let body = linked.edit(
    title: "Old", notes: "", due: nil, links: TodoLinks(project: "/repos/site", urls: ["https://example.com"]))

  #expect(body["ticket"] == nil)
  #expect(body["project"] == .string("/repos/site"))
  #expect(body["conversationKeys"] == .array([]))
  #expect(body["urls"] == .array([.string("https://example.com")]))
}

@Test func linksAChatToATodo() throws {
  let open = try todo(#","conversationKeys":["TEST-1"]"#)

  #expect(
    open.linking(chat: "TEST-2", set: true)["conversationKeys"] == .array([.string("TEST-1"), .string("TEST-2")]))
  #expect(open.linking(chat: "TEST-1", set: false)["conversationKeys"] == .array([]))
}

@Test func aNewTodoSendsOnlyTheLinksItHas() throws {
  func encoded(_ todo: NewTodo) throws -> JSONValue {
    try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(todo))
  }

  #expect(try encoded(NewTodo(title: "Call", notes: "")) == .object(["title": .string("Call"), "notes": .string("")]))
  #expect(
    try encoded(
      NewTodo(
        title: "Call", notes: "Soon",
        links: TodoLinks(
          ticket: "TEST-1", project: "/repos/visor", conversationKeys: ["TEST-2"], urls: ["https://example.com"])))
      == .object([
        "title": .string("Call"), "notes": .string("Soon"), "ticket": .string("TEST-1"),
        "project": .string("/repos/visor"), "conversationKeys": .array([.string("TEST-2")]),
        "urls": .array([.string("https://example.com")]),
      ]))
}

@Test func pickingLinksSetsAndClearsThem() {
  var links = TodoLinks()

  links.change(.ticket(TicketResult(key: "TEST-1")), set: true)
  links.change(.ticket(TicketResult(key: "TEST-2")), set: true)
  links.change(.project(Project(path: "/repos/visor")), set: true)
  links.change(.chat(LinkChat(key: "TEST-3")), set: true)
  links.change(.chat(LinkChat(key: "TEST-3")), set: true)
  links.change(.url("https://example.com"), set: true)

  #expect(
    links
      == TodoLinks(
        ticket: "TEST-2", project: "/repos/visor", conversationKeys: ["TEST-3"], urls: ["https://example.com"]))

  for choice in links.choices(projects: [], chats: []) { links.change(choice, set: false) }

  #expect(links == TodoLinks())
}

@Test func theLinksShowAsChoicesNamedFromWhatTheOwnerHas() throws {
  let links = TodoLinks(
    ticket: "TEST-1", project: "/repos/visor", conversationKeys: ["TEST-2"], urls: ["https://example.com"])
  let project = try JSONDecoder().decode(Project.self, from: Data(#"{"path":"/repos/visor","name":"Visor app"}"#.utf8))
  let chat = try JSONDecoder().decode(
    LinkChat.self, from: Data(#"{"key":"TEST-2","summary":"Fix sign-in","updatedAt":""}"#.utf8))
  let choices = links.choices(projects: [project], chats: [chat])

  #expect(choices.map(\.id) == ["ticket:TEST-1", "project:/repos/visor", "chat:TEST-2", "url:https://example.com"])
  #expect(choices.map(\.name) == ["TEST-1", "Visor app", "Fix sign-in", "https://example.com"])
  #expect(links.choices(projects: [], chats: []).map(\.name) == ["TEST-1", "visor", "TEST-2", "https://example.com"])

  let rules = links.rules(choices)

  #expect(rules.isLinked(.chat(LinkChat(key: "TEST-2"))))
  #expect(
    rules.tapped(.ticket(TicketResult(key: "TEST-9")))
      == Set(choices.map(\.id)).subtracting(["ticket:TEST-1"]).union(["ticket:TEST-9"]))
}

/// The cases `packages/shared/src/todos/planning-links.test.ts` runs too.
struct PlanningLinks: Decodable {
  struct WithChat: Decodable {
    let name: String
    let keys: [String]
    let key: String
    let set: Bool
    let expected: [String]
  }

  struct Linked: Decodable {
    let name: String
    let id: String
    let expected: String?
  }

  struct Linkable: Decodable {
    let name: String
    let linked: [String]
    let expected: [String]
  }

  struct Relinked: Decodable {
    let name: String
    let event: JSONValue
    let field: String
    let value: String
    let set: Bool
    let expected: JSONValue
  }

  let withChat: [WithChat]
  let todos: [OwnerTodo]
  let linkedTodo: [Linked]
  let linkableTodos: [Linkable]
  let relinkedEvent: [Relinked]

  static func load() throws -> PlanningLinks {
    try sharedFixture("packages/shared/src/todos/planning-links.fixtures.json")
  }
}

@Test func changesALinkListAsTheWebDoes() throws {
  for item in try PlanningLinks.load().withChat {
    #expect(TodoLinks.with(item.keys, item.key, set: item.set) == item.expected, "\(item.name)")
  }
}

@Test func findsTheTodoALinkMeansAsTheWebDoes() throws {
  let cases = try PlanningLinks.load()

  for item in cases.linkedTodo {
    #expect(OwnerTodo.linked(cases.todos, item.id)?.id == item.expected, "\(item.name)")
  }
}

@Test func offersTheTodosAnEventCanLinkAsTheWebDoes() throws {
  let cases = try PlanningLinks.load()

  for item in cases.linkableTodos {
    #expect(OwnerTodo.linkable(cases.todos, linked: item.linked).map(\.id) == item.expected, "\(item.name)")
  }
}

@Test func readsTheDashboardsTodos() throws {
  let todo = try JSONDecoder().decode(
    OwnerTodo.self,
    from: Data(
      #"{"title":"Weekly dependency review","notes":"","dueAt":"2026-11-21T15:00:00.000Z","timeZone":"America/Chicago","repeat":{"kind":"weekly","days":[6],"times":["09:00"]},"id":"todo-1","revision":0,"createdAt":"x","updatedAt":"x"}"#
        .utf8))

  #expect(todo.repeats)
  #expect(todo.due != nil)
}
