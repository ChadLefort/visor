import Foundation

public struct TodoWork: Decodable, Sendable, Hashable {
  public let state: String
  public let key: String?
  public let on: String?

  init(state: String, key: String? = nil, on: String? = nil) {
    self.state = state
    self.key = key
    self.on = on
  }

  public static func of(
    _ todos: [OwnerTodo], here: [String: TodoWork]?, there: [String: TodoWork]?
  ) -> [String: TodoWork] {
    todos.reduce(into: [:]) { work, todo in
      guard let mine = here?[todo.id] else { return }

      if !todo.mayRunElsewhere {
        work[todo.id] = mine
      } else if let there {
        work[todo.id] = there[todo.id] ?? mine
      }
    }
  }
}

public struct TodoFilter: Sendable, Hashable {
  public enum State: String, Sendable, CaseIterable, Identifiable {
    case notStarted = "not-started"
    case inProgress = "in-progress"
    case needsYou = "needs-you"
    case finished

    public var id: String { rawValue }

    public var label: String {
      switch self {
      case .notStarted: "Not started"
      case .inProgress: "In progress"
      case .needsYou: "Needs you"
      case .finished: "Finished"
      }
    }
  }

  public var text = ""
  public var state: State?
  public var general = false
  public var projects: Set<String> = []

  public init() {}

  public var narrows: Bool { state != nil || general || !projects.isEmpty }

  public func keeps(_ todo: OwnerTodo, work: [String: TodoWork], jiraProjects: [String: [String]]) -> Bool {
    matchesText(todo) && matchesWhere(todo, jiraProjects) && (todo.done || matchesState(todo, work))
  }

  public static func isGeneral(_ todo: OwnerTodo) -> Bool { todo.project == nil && todo.ticket == nil }

  public static func jiraProjects(_ settings: [String: JSONValue]) -> [String: [String]] {
    (settings[SettingKey.jiraProjects.rawValue]?.object ?? [:]).compactMapValues { $0.array?.compactMap(\.string) }
  }

  public static func project(of todo: OwnerTodo, jiraProjects: [String: [String]]) -> String? {
    todo.project ?? todo.ticket.flatMap { jiraProjects[String($0.prefix { $0 != "-" })]?.first }
  }

  public static func count(_ state: State, of todos: [OwnerTodo], work: [String: TodoWork]) -> Int {
    todos.filter { work[$0.id]?.state == state.rawValue }.count
  }

  public static func projects(
    _ todos: [OwnerTodo], jiraProjects: [String: [String]], name: (String) -> String
  ) -> [(path: String, name: String, count: Int)] {
    let counts = todos.reduce(into: [String: Int]()) { counts, todo in
      if let project = project(of: todo, jiraProjects: jiraProjects) { counts[project, default: 0] += 1 }
    }

    return counts.map { (path: $0.key, name: name($0.key), count: $0.value) }.sorted {
      switch $0.name.localizedCompare($1.name) {
      case .orderedAscending: true
      case .orderedDescending: false
      case .orderedSame: $0.path < $1.path
      }
    }
  }

  private func matchesText(_ todo: OwnerTodo) -> Bool {
    let query = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !query.isEmpty else { return true }

    return [todo.title, todo.notes, todo.ticket].contains { $0?.lowercased().contains(query) ?? false }
  }

  private func matchesWhere(_ todo: OwnerTodo, _ jiraProjects: [String: [String]]) -> Bool {
    if general { return Self.isGeneral(todo) }

    return projects.isEmpty || Self.project(of: todo, jiraProjects: jiraProjects).map(projects.contains) == true
  }

  private func matchesState(_ todo: OwnerTodo, _ work: [String: TodoWork]) -> Bool {
    guard let state else { return true }

    return work[todo.id]?.state == state.rawValue
  }
}

extension VisorClient {
  public func todoProgress() async throws -> [String: TodoWork] {
    nonisolated struct Progress: Decodable { let items: [String: TodoWork] }

    return try await get("/api/todos/progress", as: Progress.self).items
  }

  public func linkedTodoProgress() async throws -> [String: TodoWork] {
    nonisolated struct Progress: Decodable { let items: [String: TodoWork] }

    return try await get("/api/todos/progress/linked", as: Progress.self).items
  }
}
