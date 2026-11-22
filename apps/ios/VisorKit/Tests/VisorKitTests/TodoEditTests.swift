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
  let dated = repeating.edit(title: "Old", notes: "", due: due, zone: TimeZone(identifier: "UTC")!)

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

/// The cases `apps/app/src/web/calendar/event-draft.test.ts` runs too.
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
    try sharedFixture("apps/app/src/web/calendar/planning-links.fixtures.json")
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
