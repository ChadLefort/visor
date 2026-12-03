import Foundation

public struct PlannedItem: Decodable, Sendable, Hashable, Identifiable {
  public enum Kind: Sendable, Hashable {
    case todo(String)
    case snoozed(chat: String)
    case run(cron: String)

    var key: String {
      switch self {
      case .todo: "todo"
      case .snoozed: "snoozed"
      case .run: "run"
      }
    }

    public var label: String { PlannedItem.kinds.first { $0.id == key }?.label ?? key }

    public var tint: CalendarTint {
      switch self {
      case .todo: .named("yellow")
      case .snoozed: .named("purple")
      case .run: .named("teal")
      }
    }

    public var cron: String? {
      if case .run(let cron) = self { cron } else { nil }
    }

    public var filterKeys: [String] { [key] + (cron.map { [PlannedItem.cronKey($0)] } ?? []) }
  }

  public struct Runs: Decodable, Sendable, Hashable {
    public let times: [String]
    public let label: String
  }

  public let id: String
  public let kind: Kind?
  public let title: String
  public let day: String
  public let at: String
  public let runs: Runs?

  enum CodingKeys: String, CodingKey {
    case id, kind, title, day, at, todo, chat, cron, runs
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    id = try container.decode(String.self, forKey: .id)
    title = try container.decode(String.self, forKey: .title)
    day = try container.decode(String.self, forKey: .day)
    at = try container.decode(String.self, forKey: .at)
    runs = try container.decodeIfPresent(Runs.self, forKey: .runs)

    let todo = try container.decodeIfPresent(String.self, forKey: .todo)
    let chat = try container.decodeIfPresent(String.self, forKey: .chat)
    let cron = try container.decodeIfPresent(String.self, forKey: .cron)

    switch try container.decode(String.self, forKey: .kind) {
    case "todo": kind = todo.map { .todo($0) }
    case "snoozed": kind = chat.map { .snoozed(chat: $0) }
    case "run": kind = cron.map { .run(cron: $0) }
    default: kind = nil
    }
  }

  public struct Filter: Sendable, Hashable, Identifiable {
    public let id: String
    public let label: String
  }

  public static let kinds = [
    Filter(id: "todo", label: "Due todo"), Filter(id: "snoozed", label: "Wakes"), Filter(id: "run", label: "Agent run"),
  ]

  public static func cronKey(_ id: String) -> String { "cron:\(id)" }
}

extension VisorClient {
  public func planned(from start: Date, to end: Date) async throws -> [PlannedItem] {
    try await get(CalendarSources.rangePath("/api/calendar/planned", from: start, to: end))
  }
}
