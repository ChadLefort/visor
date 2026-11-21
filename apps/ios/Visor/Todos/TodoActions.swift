import Foundation
import VisorKit

/// What the todo list and a todo's page change, each at the revision the list shows.
extension AppModel {
  func addTodo(_ title: String) {
    perform("Couldn't add the todo") { try await $0.send("/api/todos", ["title": title, "notes": ""]) }
  }

  /// Completes an open todo or reopens a done one.
  func toggle(_ todo: OwnerTodo) {
    perform(todo.done ? "Couldn't reopen the todo" : "Couldn't complete the todo") {
      try await $0.send("/api/todos/\(todo.id)/\(todo.done ? "reopen" : "complete")", ["revision": todo.revision])
    }
  }

  func delete(_ todo: OwnerTodo) {
    perform("Couldn't delete the todo") {
      try await $0.send("/api/todos/\(todo.id)/delete", ["revision": todo.revision])
    }
  }

  func edit(_ todo: OwnerTodo, title: String, notes: String, due: Date?, links: TodoLinks? = nil) {
    let body = todo.edit(title: title, notes: notes, due: due, links: links)

    perform("Couldn't save the todo") { try await $0.send("/api/todos/\(todo.id)/edit", body) }
  }

  /// Starts Visor on a todo and answers the conversation its work is in.
  func start(_ todo: OwnerTodo) async -> String? {
    nonisolated struct Started: Decodable { let key: String? }

    let started = await attempt("Couldn't start the todo") {
      try await $0.post(
        "/api/todos/\(todo.id)/start", ["revision": JSONValue.number(Double(todo.revision)), "action": .string("run")],
        as: Started?.self)
    }

    return (started ?? nil)?.key
  }
}
