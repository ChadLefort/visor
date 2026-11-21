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

@Test func linksAChatToATodoAndTakesItOff() throws {
  let open = try todo(#","conversationKeys":["TEST-1"]"#)

  #expect(
    open.linking(chat: "TEST-2", set: true)["conversationKeys"] == .array([.string("TEST-1"), .string("TEST-2")]))
  #expect(open.linking(chat: "TEST-1", set: true)["conversationKeys"] == .array([.string("TEST-1")]))
  #expect(open.linking(chat: "TEST-1", set: false)["conversationKeys"] == .array([]))
  #expect(try todo(#","series":"todo-0""#).seriesID == "todo-0")
  #expect(open.seriesID == "t1")
}

@Test func anEventLinksARepeatingTodoByItsOpenOccurrenceOnce() throws {
  let done = try todo(#","series":"t0","completedAt":"2026-11-02T00:00:00Z""#)
  let open = try JSONDecoder().decode(
    OwnerTodo.self,
    from: Data(
      #"{"id":"t2","title":"Again","notes":"","series":"t0","revision":1,"createdAt":"2026-11-01T00:00:00Z","updatedAt":"2026-11-01T00:00:00Z"}"#
        .utf8))
  let other = try JSONDecoder().decode(
    OwnerTodo.self,
    from: Data(
      #"{"id":"t3","title":"Other","notes":"","revision":1,"createdAt":"2026-11-01T00:00:00Z","updatedAt":"2026-11-01T00:00:00Z"}"#
        .utf8))
  let todos = [done, open, other]

  #expect(OwnerTodo.linked(todos, "t1")?.id == "t2")
  #expect(OwnerTodo.linked(todos, "t0")?.id == "t2")
  #expect(OwnerTodo.linkable(todos, linked: []).map(\.id) == ["t2", "t3"])
  #expect(OwnerTodo.linkable(todos, linked: ["t1"]).map(\.id) == ["t3"])
}
