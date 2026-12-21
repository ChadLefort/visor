import Foundation
import Testing

@testable import VisorKit

private func todos(_ json: String) throws -> [OwnerTodo] {
  try JSONDecoder().decode([OwnerTodo].self, from: Data(json.utf8))
}

private let repeating = """
  [{"id":"todo-1","title":"Water","notes":"","series":"todo-1","completedAt":"2026-11-20T09:00:00.000Z",
  "createdAt":"2026-11-19T09:00:00.000Z","updatedAt":"2026-11-20T09:00:00.000Z","revision":1},
  {"id":"todo-2","title":"Water","notes":"","series":"todo-1",
  "createdAt":"2026-11-20T09:00:00.000Z","updatedAt":"2026-11-20T09:00:00.000Z","revision":0}]
  """

@Test func anEventListsEveryKindOfLinkItHolds() {
  let links = VisorEvent.Links(todoIds: ["todo-9"], conversationKeys: ["TEST-1"], urls: ["https://example.com"])

  #expect(links.choices(todos: [], chats: []).map(\.kind) == [.todo, .chat, .url])
}

@Test func takingARepeatingTodoOffAnEventTakesOffItsOldOccurrence() throws {
  let todos = try todos(repeating)
  var links = VisorEvent.Links(todoIds: ["todo-1", "todo-9"])
  let shown = try #require(links.choices(todos: todos, chats: []).first)

  #expect(shown == .todo(LinkTodo(id: "todo-2", title: "Water")))

  links.change(shown, set: false, todos: todos)
  #expect(links.todoIds == ["todo-9"])
}

@Test func anEventTakesNoMoreOfAKindOnceItIsFull() {
  var links = VisorEvent.Links()

  for number in 0..<ServerLimits.server.links {
    links.change(.url("https://example.com/\(number)"), set: true, todos: [])
  }

  #expect(links.rules(links.choices(todos: [], chats: [])).full == [.url])
}
