import Foundation

public enum TodosService {
  public static let root = QueryKey("todos")

  private nonisolated struct Progress: Decodable, Sendable { let items: [String: TodoWork] }

  public static let progress = Query<[String: TodoWork]>.get(
    root.appending("progress"), "/api/todos/progress", as: Progress.self
  ) { $0.items }

  public static func toggle(_ todo: OwnerTodo) -> Mutation<Void> {
    Mutation {
      try await $0.send(VisorClient.todoPath(todo, todo.done ? "reopen" : "complete"), ["revision": todo.revision])
    }
    .editing { store in
      store.update(ChatsService.dashboard) { dashboard in
        guard let index = dashboard.todos?.firstIndex(where: { $0.id == todo.id }) else { return }

        dashboard.todos?[index].completedAt = todo.done ? nil : ISO8601.string(.now)
      }
    }
  }

  public static func move(_ todo: OwnerTodo, before: String?) -> Mutation<Void> {
    Mutation {
      try await $0.send(VisorClient.todoPath(todo, "move"), ["beforeId": before.map(JSONValue.string) ?? .null])
    }
    .editing { store in
      store.update(ChatsService.dashboard) { dashboard in
        guard var todos = dashboard.todos, let index = todos.firstIndex(where: { $0.id == todo.id }) else { return }

        let moving = todos.remove(at: index)

        todos.insert(moving, at: before.flatMap { id in todos.firstIndex { $0.id == id } } ?? todos.endIndex)
        dashboard.todos = todos
      }
    }
  }

  public static let linkedProgress = Query<[String: TodoWork]>.get(
    root.appending("progress", "linked"), "/api/todos/progress/linked", as: Progress.self
  ) { $0.items }
}
