import Foundation

public enum TodoRepeat: String, Sendable, CaseIterable {
  case never, daily, weekly, monthly, custom

  public static let offered: [TodoRepeat] = [.never, .daily, .weekly, .monthly]

  public init(_ schedule: JSONValue?) {
    guard let schedule else {
      self = .never
      return
    }

    switch CronSchedule(schedule) {
    case .weekly(let days, _): self = days.count == 7 ? .daily : .weekly
    case .monthly: self = .monthly
    default: self = .custom
    }
  }

  public var label: String { rawValue.capitalized }

  public func schedule(due: Date, zone: TimeZone, current: JSONValue?) -> JSONValue? {
    var calendar = Calendar(identifier: .gregorian)

    calendar.timeZone = zone

    let parts = calendar.dateComponents([.hour, .minute, .weekday, .day], from: due)

    return schedule(
      weekday: (parts.weekday ?? 1) - 1, day: parts.day ?? 1,
      time: String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0), current: current)
  }

  // oxlint-disable-next-line visor/comments -- Calendar weekdays start at 1, cron's at 0
  /// `weekday` counts from 0 for Sunday, as cron does, not from 1 as Calendar does.
  func schedule(weekday: Int, day: Int, time: String, current: JSONValue?) -> JSONValue? {
    switch self {
    case .never: nil
    case .custom: current
    case .daily: CronSchedule.weekly(days: Array(0...6), times: [time]).json
    case .weekly: CronSchedule.weekly(days: [weekday], times: [time]).json
    case .monthly: CronSchedule.monthly(day: day, times: [time]).json
    }
  }

  public static func on(_ days: Set<Int>, _ schedule: JSONValue?) -> JSONValue? {
    guard let schedule, case .weekly(_, let times) = CronSchedule(schedule) else { return schedule }

    return CronSchedule.weekly(days: days.sorted(), times: times).json
  }

  public static func days(_ schedule: JSONValue?) -> Set<Int> {
    guard let schedule, case .weekly(let days, _) = CronSchedule(schedule) else { return [] }

    return Set(days)
  }

  public static func times(_ schedule: JSONValue?) -> [String] {
    switch schedule.flatMap(CronSchedule.init) {
    case .weekly(_, let times), .monthly(_, let times): times
    default: []
    }
  }

  public static func day(_ schedule: JSONValue?) -> Int? {
    guard let schedule, case .monthly(let day, _) = CronSchedule(schedule) else { return nil }

    return day
  }
}
