import Foundation

/// One of the owner's todos, as the dashboard lists them in order: open ones, and ones done this week.
public struct OwnerTodo: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let notes: String
  /// The first of a repeating todo's occurrences, which events link the series by.
  public let series: String?
  public let dueAt: String?
  public let timeZone: String?
  /// A repeating todo's schedule, which the app shows but leaves to the web to change.
  public let schedule: JSONValue?
  public let conversationKeys: [String]?
  public let urls: [String]?
  public let ticket: String?
  public let project: String?
  /// How Start runs it, which the app leaves to the web to change.
  public let start: JSONValue?
  public let revision: Int
  public let completedAt: String?
  public let createdAt: String
  public let updatedAt: String

  enum CodingKeys: String, CodingKey {
    case id, title, notes, series, dueAt, timeZone, conversationKeys, urls, ticket, project, start, revision,
      completedAt
    case createdAt, updatedAt
    case schedule = "repeat"
  }

  public var due: Date? { dueAt.flatMap(ISO8601.date) }
  public var done: Bool { completedAt != nil }
  public var repeats: Bool { schedule != nil }
}

/// The todo list's groups, by the owner's day, as the web's `groupTodos` makes them.
public struct TodoGroups: Sendable {
  /// Due today or earlier, overdue ones included.
  public var today: [OwnerTodo] = []
  /// Due later, a group per day in date order.
  public var upcoming: [(day: Date, todos: [OwnerTodo])] = []
  /// No due date.
  public var someday: [OwnerTodo] = []
  /// Done, the latest first.
  public var completed: [OwnerTodo] = []

  public init(_ todos: [OwnerTodo], now: Date = .now, calendar: Calendar = .current) {
    let today = calendar.startOfDay(for: now)
    var later: [Date: [OwnerTodo]] = [:]

    for todo in todos {
      if todo.done {
        completed.append(todo)
      } else if let due = todo.due {
        let day = calendar.startOfDay(for: due)

        if day <= today { self.today.append(todo) } else { later[day, default: []].append(todo) }
      } else {
        someday.append(todo)
      }
    }

    upcoming = later.keys.sorted().map { ($0, later[$0] ?? []) }
    completed.sort { ($0.completedAt ?? "") > ($1.completedAt ?? "") }
  }
}

extension VisorClient {
  private static func todoPath(_ todo: OwnerTodo, _ action: String) -> String {
    "/api/todos/\(escape(todo.id))/\(action)"
  }

  public func addTodo(_ title: String) async throws { try await send("/api/todos", ["title": title, "notes": ""]) }

  /// Completes an open todo or reopens a done one, at the revision the list shows.
  public func toggle(_ todo: OwnerTodo) async throws {
    try await send(Self.todoPath(todo, todo.done ? "reopen" : "complete"), ["revision": todo.revision])
  }

  public func delete(_ todo: OwnerTodo) async throws {
    try await send(Self.todoPath(todo, "delete"), ["revision": todo.revision])
  }

  /// Saves a body from `OwnerTodo.edit`.
  public func edit(_ todo: OwnerTodo, _ body: [String: JSONValue]) async throws {
    try await send(Self.todoPath(todo, "edit"), body)
  }

  /// Starts Visor on a todo and answers the conversation its work is in.
  public func start(_ todo: OwnerTodo) async throws -> String? {
    nonisolated struct Started: Decodable { let key: String? }

    let started = try await post(
      Self.todoPath(todo, "start"), ["revision": JSONValue.number(Double(todo.revision)), "action": .string("run")],
      as: Started?.self)

    return started?.key
  }
}
