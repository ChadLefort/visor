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
