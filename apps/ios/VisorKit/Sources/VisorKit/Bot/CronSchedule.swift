import Foundation

public enum CronSchedule: Sendable, Hashable {
  public enum Unit: String, Sendable, CaseIterable, Decodable {
    case minutes, hours
  }

  case once(at: String)
  case weekly(days: [Int], times: [String])
  case monthly(day: Int, times: [String])
  case interval(every: Int, unit: Unit)

  public init?(_ json: JSONValue) {
    let times = json["times"]?.array?.compactMap(\.string)

    switch json["kind"]?.string {
    case "once":
      guard let at = json["at"]?.string else { return nil }

      self = .once(at: at)
    case "weekly":
      guard let days = json["days"]?.array?.compactMap(\.number), let times else { return nil }

      self = .weekly(days: days.map { Int($0) }, times: times)
    case "monthly":
      guard let day = json["day"]?.number, let times else { return nil }

      self = .monthly(day: Int(day), times: times)
    case "interval":
      guard let every = json["every"]?.number, let unit = json["unit"]?.string.flatMap(Unit.init) else { return nil }

      self = .interval(every: Int(every), unit: unit)
    default:
      return nil
    }
  }

  public var json: JSONValue {
    switch self {
    case .once(let at): .object(["kind": .string("once"), "at": .string(at)])
    case .weekly(let days, let times):
      .object([
        "kind": .string("weekly"), "days": .array(days.map { .number(Double($0)) }),
        "times": .array(times.map(JSONValue.string)),
      ])
    case .monthly(let day, let times):
      .object(["kind": .string("monthly"), "day": .number(Double(day)), "times": .array(times.map(JSONValue.string))])
    case .interval(let every, let unit):
      .object(["kind": .string("interval"), "every": .number(Double(every)), "unit": .string(unit.rawValue)])
    }
  }
}

extension CronSchedule {
  public var problem: String? {
    switch self {
    case .once(let at):
      guard let utc = CronDraft.calendar("UTC"), let date = CronDraft.date(wallClock: at, calendar: utc),
        CronDraft.wallClock(date, calendar: utc) == at
      else { return "at" }

      return nil
    case .weekly(let days, let times):
      guard !days.isEmpty, Set(days).count == days.count, days.allSatisfy({ (0...6).contains($0) }) else {
        return "days"
      }

      return Self.timesProblem(times)
    case .monthly(let day, let times):
      guard CronDraft.monthDayRange.contains(day) else { return "day" }

      return Self.timesProblem(times)
    case .interval(let every, let unit):
      return (unit == .minutes ? CronDraft.minuteRange : CronDraft.hourRange).contains(every) ? nil : unit.rawValue
    }
  }

  private static func timesProblem(_ times: [String]) -> String? {
    let valid =
      !times.isEmpty && times.count <= CronDraft.maxTimes && Set(times).count == times.count
      && times.allSatisfy(isClock)

    return valid ? nil : "times"
  }

  private static func isClock(_ text: String) -> Bool {
    let parts = text.split(separator: ":", omittingEmptySubsequences: false)

    guard parts.count == 2, parts.allSatisfy({ $0.count == 2 && $0.allSatisfy { $0.isASCII && $0.isNumber } }),
      let hour = Int(parts[0]), let minute = Int(parts[1])
    else { return false }

    return hour < 24 && minute < 60
  }
}
