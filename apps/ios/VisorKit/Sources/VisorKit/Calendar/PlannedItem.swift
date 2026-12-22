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

    private var look: Filter? { PlannedItem.kinds.first { $0.kind == key } }

    public var label: String { look?.label ?? key }

    public var tint: CalendarTint { .named(look?.color ?? "blue") }

    public var cron: String? {
      if case .run(let cron) = self { cron } else { nil }
    }

    public var filterKeys: [String] { [key] + (cron.map { [PlannedItem.cronKey($0)] } ?? []) }
  }

  public struct Runs: Decodable, Sendable, Hashable {
    private enum CodingKeys: String, CodingKey { case label, times }

    public let label: String
    public let times: [Date]

    public init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      label = try container.decode(String.self, forKey: .label)
      times = try container.decode([String].self, forKey: .times).compactMap(ISO8601.date)
    }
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

  public struct Filter: Decodable, Sendable, Hashable, Identifiable {
    public let kind: String
    public let label: String
    let color: String

    public var id: String { kind }
    public var tint: CalendarTint { .named(color) }
  }

  public static var kinds: [Filter] { Contract.shared.plannedKinds }

  public static func cronKey(_ id: String) -> String { "cron:\(id)" }
}
