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
