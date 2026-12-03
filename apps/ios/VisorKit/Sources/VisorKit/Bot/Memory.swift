import Foundation

public struct MemoryOverview: Decodable, Sendable, Hashable {
  public let enabled: Bool
  public let memories: [MemorySummary]
  public let review: MemoryReview

  public func memory(_ id: String) -> MemorySummary? { memories.first { $0.id == id } }
}

public struct MemorySummary: Decodable, Sendable, Hashable, Identifiable {
  public enum Kind: String, OpenEnum, Sendable {
    case bot, projects, project, other

    public init(unknown: String) { self = .other }
  }

  public let id: String
  public let kind: Kind
  public let name: String
  public let file: String
  public let enabled: Bool
  public let entries: [MemoryEntry]

  public func shown(flaggedOnly: Bool) -> [MemoryEntry] {
    let flagged = entries.filter(\.flagged)

    return flaggedOnly ? flagged : flagged + entries.filter { !$0.flagged }
  }
}

public struct MemoryEntry: Decodable, Sendable, Hashable, Identifiable {
  public enum Verdict: String, OpenEnum, Sendable {
    case current, outdated, repeated, unknown, other

    public init(unknown: String) { self = .other }
  }

  public let text: String
  public let verdict: Verdict?
  public let reason: String?
  public let kept: Bool?

  public var id: String { text }

  public var flagged: Bool { kept != true && (verdict == .outdated || verdict == .repeated) }
}

public struct MemoryReview: Decodable, Sendable, Hashable {
  public let settings: [String: JSONValue]
  public let nextAt: String?
  public let running: Bool
  public let runs: [Run]

  public struct Run: Decodable, Sendable, Hashable {
    public let at: String
    public let outcome: String
    public let checked: Int
    public let flagged: Int
    public let error: String?
    public let chats: [Chat]?
  }

  public struct Chat: Decodable, Sendable, Hashable {
    public let memory: String
    public let chat: String
  }

  public var enabled: Bool { settings["enabled"]?.bool ?? false }
  public var time: String { settings["time"]?.string ?? "" }
  public var days: Set<Int> {
    settings["days"]?.array.map { Set($0.compactMap { $0.number.map(Int.init) }) } ?? Set(0..<7)
  }

  public func changed(enabled: Bool, time: String, days: Set<Int>, timeZone: String) -> [String: JSONValue] {
    var next = settings

    next["enabled"] = .bool(enabled)
    next["time"] = .string(time)
    next["timeZone"] = .string(timeZone)
    next["days"] = days.count == 7 ? nil : .array(days.sorted().map { .number(Double($0)) })

    return next
  }
}

extension VisorClient {
  public func memoryOverview() async throws -> MemoryOverview { try await get("/api/memory/overview") }

  public func turnMemory(_ id: String?, on: Bool) async throws -> MemoryOverview {
    struct Switch: Encodable {
      let id: String?
      let enabled: Bool
    }

    return try await post("/api/memory/switch", Switch(id: id, enabled: on))
  }

  public func changeMemoryEntry(in id: String, entry: String?, to text: String?) async throws -> MemoryOverview {
    struct Change: Encodable {
      let id: String
      let entry: String?
      let text: String?
    }

    return try await post("/api/memory/entry", Change(id: id, entry: entry, text: text))
  }

  public func keepMemoryEntry(in id: String, entry: String) async throws -> MemoryOverview {
    try await post("/api/memory/keep", ["id": id, "entry": entry])
  }

  public func saveMemoryReview(_ settings: [String: JSONValue]) async throws -> MemoryOverview {
    try await post("/api/memory/review", settings)
  }

  public func runMemoryReview() async throws -> MemoryOverview { try await post("/api/memory/review/run") }
}
