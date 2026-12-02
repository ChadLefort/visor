import Foundation

public struct TodoWork: Decodable, Sendable, Hashable {
  public let state: String
  public let key: String?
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

  public func keeps(_ todo: OwnerTodo, work: [String: TodoWork]) -> Bool {
    matchesText(todo) && matchesWhere(todo) && (todo.done || matchesState(todo, work))
  }

  public static func isGeneral(_ todo: OwnerTodo) -> Bool { todo.project == nil && todo.ticket == nil }

  public static func projects(_ todos: [OwnerTodo]) -> [(path: String, count: Int)] {
    let counts = todos.reduce(into: [String: Int]()) { counts, todo in
      if let project = todo.project { counts[project, default: 0] += 1 }
    }

    return counts.map { (path: $0.key, count: $0.value) }.sorted {
      (ProjectGroups.repositoryName($0.path), $0.path) < (ProjectGroups.repositoryName($1.path), $1.path)
    }
  }

  private func matchesText(_ todo: OwnerTodo) -> Bool {
    let query = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !query.isEmpty else { return true }

    return [todo.title, todo.notes, todo.ticket].contains { $0?.lowercased().contains(query) ?? false }
  }

  private func matchesWhere(_ todo: OwnerTodo) -> Bool {
    if general { return Self.isGeneral(todo) }

    return projects.isEmpty || todo.project.map(projects.contains) == true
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
}
