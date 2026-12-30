import Foundation

public struct MemoryOverview: Decodable, Sendable, Hashable {
  public let enabled: Bool
  public let folder: String?
  public let memories: [MemorySummary]
  public let review: MemoryReview

  public func memory(_ id: String) -> MemorySummary? { memories.first { $0.id == id } }

  public func place(_ memory: MemorySummary) -> String {
    guard let folder, memory.file.hasPrefix(folder + "/") else { return memory.file }

    return String(memory.file.dropFirst(folder.count + 1))
  }
}

public struct MemorySummary: Decodable, Sendable, Hashable, Identifiable {
  public enum Kind: String, OpenEnum, Sendable, CaseIterable {
    case bot, projects, project, other

    public init(unknown: String) { self = .other }
  }

  public let id: String
  public let kind: Kind
  public let name: String
  public let file: String
  public let limit: Int
  public let enabled: Bool
  public let entries: [MemoryEntry]

  // oxlint-disable-next-line visor/comments -- a JavaScript string's length counts UTF-16 units
  /// Counted in UTF-16 units, as the server counts a budget.
  public var used: Int { entries.map(\.text).joined(separator: MemoryBudgetRules.shared.entrySeparator).utf16.count }

  public var nearlyFull: Bool { Double(used) > Double(limit) * MemoryBudgetRules.shared.nearlyFull }

  public var size: String {
    "\(used.formatted()) of \(limit.formatted()) characters\(used > limit ? ", over budget" : "")"
  }

  public var flagged: Int { entries.filter(\.flagged).count }

  public func shown(flaggedOnly: Bool) -> [MemoryEntry] { flaggedOnly ? entries.filter(\.flagged) : entries }
}

public struct MemoryEntry: Decodable, Sendable, Hashable, Identifiable {
  public enum Verdict: String, OpenEnum, Sendable, CaseIterable {
    case current, outdated, repeated, unknown, other

    public init(unknown: String) { self = .other }
  }

  public let text: String
  public let verdict: Verdict?
  public let reason: String?
  public let kept: Bool?
  public let flagged: Bool

  public var id: String { text }
}

// oxlint-disable-next-line visor/comments -- mirrors MEMORY_WORDS from the shared package
/// What Settings, Memory says, as `MEMORY_WORDS` in `@visor/shared/agents/memory` has it.
public enum MemoryWords {
  public struct Group: Decodable, Sendable {
    public let id: String
    public let title: String
    public let kinds: [MemorySummary.Kind]
  }

  struct Words: Decodable, Sendable {
    let intro: String
    let about: String
    let reviewTitle: String
    let reviewAbout: String
    let empty: String
    let groups: [Group]
    let readers: Readers
    let verdicts: [String: String]
    let kept: String
    let budgetTitle: String
    let budgetAbout: String
    let budgets: [String: String]
    let entryLength: String
    let projectBudget: String
  }

  struct Readers: Decodable, Sendable {
    let bot: String
    let projects: String
    let project: [String]
  }

  private static var words: Words { Contract.shared.memory }

  public static var intro: String { words.intro }
  public static var about: String { words.about }
  public static var reviewTitle: String { words.reviewTitle }
  public static var reviewAbout: String { words.reviewAbout }
  public static var empty: String { words.empty }
  public static var groups: [Group] { words.groups }
  public static var kept: String { words.kept }
  public static var budgetTitle: String { words.budgetTitle }
  public static var budgetAbout: String { words.budgetAbout }
  public static var entryLength: String { words.entryLength }
  public static var projectBudget: String { words.projectBudget }

  public static func budget(_ file: String) -> String { words.budgets[file] ?? file }

  public static func readers(_ memory: MemorySummary) -> String {
    switch memory.kind {
    case .project: words.readers.project.joined(separator: memory.id)
    case .projects: words.readers.projects
    case .bot, .other: words.readers.bot
    }
  }

  public static func verdict(_ verdict: MemoryEntry.Verdict) -> String { words.verdicts[verdict.rawValue] ?? "" }

  public static func entries(_ count: Int) -> String {
    count == 0 ? "No entries" : "\(count.formatted()) \(count == 1 ? "entry" : "entries")"
  }
}

public struct MemoryReview: Decodable, Sendable, Hashable {
  public let settings: [String: JSONValue]
  public let running: Bool
  public let recheckMs: Int?
  public let runs: [Run]
  public let status: [String]

  public struct Run: Decodable, Sendable, Hashable {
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
    next["days"] = .array(days.sorted().map { .number(Double($0)) })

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
