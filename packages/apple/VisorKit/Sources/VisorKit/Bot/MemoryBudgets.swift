import Foundation

public struct MemoryBudget: Identifiable, Sendable {
  public let key: String
  public let label: String
  public let bounds: ClosedRange<Int>
  public let step: Int
  public let fallback: Int

  public var id: String { key }

  public func saved(in settings: [String: JSONValue]) -> Int? { settings[key]?.number.map(Int.init) }

  public func value(in settings: [String: JSONValue]) -> Int { saved(in: settings) ?? fallback }

  public func snapped(_ value: Double) -> Int {
    let steps = ((value - Double(bounds.lowerBound)) / Double(step)).rounded()

    return min(max(bounds.lowerBound + Int(steps) * step, bounds.lowerBound), bounds.upperBound)
  }
}

extension MemoryBudget {
  private static var rules: MemoryBudgetRules { .shared }

  // oxlint-disable-next-line visor/comments -- the desktop's MemoryBudgets lists them in this order
  /// The file budgets in the order the desktop lists them, then the longest entry.
  public static var all: [MemoryBudget] {
    let files = ["user", "memory", "project", "soul"].compactMap { file -> MemoryBudget? in
      guard let key = rules.settings[file], let fallback = rules.defaults[file] else { return nil }

      return MemoryBudget(
        key: key, label: MemoryWords.shared.budget(file), bounds: rules.range.min...rules.range.max,
        step: rules.range.step, fallback: fallback)
    }
    let entry = MemoryBudget(
      key: rules.entrySetting, label: MemoryWords.shared.entryLength, bounds: rules.entry.min...rules.entry.max,
      step: rules.entry.step, fallback: rules.entry.default ?? rules.entry.min)

    return files + [entry]
  }

  public static func project(in settings: [String: JSONValue]) -> MemoryBudget? {
    all.first { $0.key == rules.settings["project"] }.map { global in
      MemoryBudget(
        key: global.key, label: MemoryWords.shared.projectBudget, bounds: global.bounds, step: global.step,
        fallback: global.value(in: settings))
    }
  }

  public static var projectInstructions: MemoryBudget {
    MemoryBudget(
      key: "projectInstructionsLimit",
      label: "Project instructions length, per file",
      bounds: rules.projectInstructions.min...rules.projectInstructions.max,
      step: rules.projectInstructions.step,
      fallback: rules.projectInstructions.default ?? rules.projectInstructions.min)
  }

  public static func size(_ characters: Int) -> String {
    "\(characters.formatted()) characters, about \(tokens(characters).formatted()) tokens"
  }

  public static func tokens(_ characters: Int) -> Int {
    Int((Double(characters) / Double(rules.charactersPerToken)).rounded())
  }
}

public struct MemoryBudgetRules: Decodable, Sendable {
  public struct Bounds: Decodable, Sendable {
    public let min: Int
    public let max: Int
    public let step: Int
    public let `default`: Int?
  }

  public let defaults: [String: Int]
  public let range: Bounds
  public let settings: [String: String]
  public let entry: Bounds
  public let entrySetting: String
  let entrySeparator: String
  let nearlyFull: Double
  public let projectInstructions: Bounds
  public let charactersPerToken: Int

  public static var shared: MemoryBudgetRules { Contract.shared.memoryBudgets }
}
