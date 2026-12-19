import Foundation

public struct OwnerTodo: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let notes: String
  public let series: String?
  public let dueAt: String?
  public let timeZone: String?
  public let schedule: JSONValue?
  public let conversationKeys: [String]?
  public let urls: [String]?
  public let ticket: String?
  public let project: String?
  public let start: JSONValue?
  public let asked: [String]?
  public let revision: Int
  public let completedAt: String?
  public let createdAt: String
  public let updatedAt: String

  enum CodingKeys: String, CodingKey {
    case id, title, notes, series, dueAt, timeZone, conversationKeys, urls, ticket, project, start, asked, revision,
      completedAt
    case createdAt, updatedAt
    case schedule = "repeat"
  }

  public var due: Date? { dueAt.flatMap(ISO8601.date) }
  public var done: Bool { completedAt != nil }
  public var repeats: Bool { schedule != nil }

  public var mayRunElsewhere: Bool { start?["instance"]?.string?.isEmpty == false || asked?.isEmpty == false }
}

public struct TodoStarted: Decodable, Sendable, Hashable {
  public let key: String
  public let on: String?
}

public struct TodoGroups: Sendable {
  public var today: [OwnerTodo] = []
  public var upcoming: [(day: Date, todos: [OwnerTodo])] = []
  public var someday: [OwnerTodo] = []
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

public struct TodoDrop: Sendable, Hashable {
  public let before: String?

  public init?(_ order: [String], moving id: String, onto target: String) {
    guard target != id, let from = order.firstIndex(of: id), let to = order.firstIndex(of: target) else { return nil }

    let rest = order.filter { $0 != id }
    let next = rest.firstIndex(of: target).flatMap { $0 + 1 < rest.count ? rest[$0 + 1] : nil }
    let before = to > from ? next : target

    guard before != (from + 1 < order.count ? order[from + 1] : nil) else { return nil }

    self.before = before
  }
}

extension VisorClient {
  private static func todoPath(_ todo: OwnerTodo, _ action: String) -> String {
    "/api/todos/\(escape(todo.id))/\(action)"
  }

  public func addTodo(_ todo: NewTodo) async throws {
    try await send("/api/todos", todo)
  }

  public func toggle(_ todo: OwnerTodo) async throws {
    try await send(Self.todoPath(todo, todo.done ? "reopen" : "complete"), ["revision": todo.revision])
  }

  public func delete(_ todo: OwnerTodo) async throws {
    try await send(Self.todoPath(todo, "delete"), ["revision": todo.revision])
  }

  @discardableResult
  public func edit(_ todo: OwnerTodo, _ body: [String: JSONValue]) async throws -> OwnerTodo {
    try await post(Self.todoPath(todo, "edit"), body)
  }

  public func move(_ todo: OwnerTodo, before: String?) async throws {
    try await send(Self.todoPath(todo, "move"), ["beforeId": before.map(JSONValue.string) ?? .null])
  }

  public func start(_ todo: OwnerTodo) async throws -> TodoStarted? {
    try await post(
      Self.todoPath(todo, "start"), ["revision": JSONValue.number(Double(todo.revision)), "action": .string("run")],
      as: TodoStarted?.self)
  }
}
