import Foundation

/// One of the owner's todos, as the dashboard lists them in order: open ones, and ones done this week.
public struct OwnerTodo: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let notes: String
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
    case id, title, notes, dueAt, timeZone, conversationKeys, urls, ticket, project, start, revision, completedAt
    case createdAt, updatedAt
    case schedule = "repeat"
  }

  public var due: Date? { dueAt.flatMap(Date.init(iso:)) }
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

extension Date {
  /// An ISO 8601 instant as the server writes them, with or without fractional seconds.
  public init?(iso: String) {
    let precise = ISO8601DateFormatter()

    precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    guard let date = precise.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }

    self = date
  }
}
