import Foundation

public struct CronDraft: Sendable, Hashable {
  public enum Kind: String, Sendable, CaseIterable, Decodable {
    case once, weekly, monthly, interval
  }

  public enum Discord: String, Sendable, CaseIterable {
    case off, channel, dm
  }

  public static var minuteRange: ClosedRange<Int> { Contract.shared.crons.minutes.range }
  public static var hourRange: ClosedRange<Int> { Contract.shared.crons.hours.range }
  public static var maxTimes: Int { Contract.shared.crons.maxTimes }
  public static var scriptMinutesRange: ClosedRange<Int> { Contract.shared.crons.scriptMinutes.range }
  public static var defaultScriptMinutes: Int { Contract.shared.crons.scriptMinutes.default }
  static var defaults: CronLimits.Draft { Contract.shared.crons.draft }

  public var thinking: ThinkingLevel { model?.thinking ?? Contract.shared.cronThinkingLevel }

  public mutating func choose(_ option: ModelOption, thinking wanted: ThinkingLevel? = nil) {
    let level = wanted ?? thinking

    model = ChosenModel(
      option, thinking: option.thinkingLevels.contains(level) ? level : Contract.shared.cronThinkingLevel)
  }

  public var name = ""
  public var prompt = ""
  public var enabled = true
  public var kind = Self.defaults.kind
  public var at: String
  public var days = Set(Self.defaults.days)
  public var times = [Self.defaults.time]
  public var day = Self.defaults.day
  public var every = Self.defaults.every
  public var unit = Self.defaults.unit
  public var project: String?
  public var discord = Discord.off
  public var keepFinishedRuns = false
  public var script: String?
  public var scriptMinutes = Self.defaultScriptMinutes
  public var model: ChosenModel?
  public var fast = false
  public var sandboxed = false
  public let timeZone: String
  public let editsSchedule: Bool

  public init(_ cron: Cron?, now: Date = .now, zone: TimeZone = .current) {
    timeZone = cron?.timeZone ?? zone.identifier
    editsSchedule = cron == nil || cron?.schedule != nil

    let calendar = Self.calendar(timeZone) ?? Calendar.current
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now

    at = String(Self.wallClock(tomorrow, calendar: calendar).prefix(11)) + Self.defaults.time

    guard let cron else { return }

    name = cron.name ?? ""
    prompt = cron.prompt ?? ""
    enabled = cron.isEnabled
    project = cron.stored["project"]?.string
    keepFinishedRuns = cron.stored["keepFinishedRuns"]?.bool == true
    script = cron.stored["script"]?.string
    scriptMinutes = cron.stored["scriptTimeoutMinutes"]?.number.map { Int($0) } ?? Self.defaultScriptMinutes
    model = ChosenModel(cron.stored["model"])
    fast = cron.stored["fast"]?.bool == true
    sandboxed = cron.stored["sandboxed"]?.bool == true

    if cron.stored["discord"]?.bool == true { discord = cron.stored["discordDm"]?.bool == true ? .dm : .channel }

    switch cron.schedule {
    case .once(let at):
      kind = .once
      self.at = at
    case .weekly(let days, let times):
      kind = .weekly
      self.days = Set(days)
      self.times = times
    case .monthly(let day, let times):
      kind = .monthly
      self.day = day
      self.times = times
    case .interval(let every, let unit):
      kind = .interval
      self.every = every
      self.unit = unit
    case nil: break
    }
  }

  public var schedule: CronSchedule {
    let times = Set(times).sorted()

    return switch kind {
    case .once: .once(at: at)
    case .weekly: .weekly(days: days.sorted(), times: times)
    case .monthly: .monthly(day: day, times: times)
    case .interval: .interval(every: every, unit: unit)
    }
  }

  public func problem(now: Date = .now) -> String? {
    if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Name the cron." }

    if prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Write a prompt." }

    guard editsSchedule else { return nil }

    switch kind {
    case .once:
      let calendar = Self.calendar(timeZone) ?? Calendar.current

      guard let date = Self.date(wallClock: at, calendar: calendar) else { return "Pick a date and time." }

      return enabled && date <= now ? "Pick a time in the future." : nil
    case .weekly where days.isEmpty: return "Pick at least one day."
    case .weekly, .monthly: return times.isEmpty ? "Add a time." : nil
    case .interval:
      let range = unit == .minutes ? Self.minuteRange : Self.hourRange

      guard !range.contains(every) else { return nil }

      return unit == .minutes
        ? "Run it every \(range.lowerBound) minutes to \(range.upperBound / 60) hours."
        : "Run it every \(range.lowerBound) to \(range.upperBound) hours."
    }
  }

  public func body(for cron: Cron?) -> [String: JSONValue] {
    var body = cron?.stored ?? ["timeZone": .string(timeZone)]

    for key in ["id", "createdAt", "updatedAt", "nextRunAt", "summary", "runs"] { body[key] = nil }

    body["name"] = .string(name.trimmingCharacters(in: .whitespacesAndNewlines))
    body["prompt"] = .string(prompt)
    body["enabled"] = .bool(enabled)
    body["project"] = project.map(JSONValue.string)
    body["discord"] = discord == .off ? nil : .bool(true)
    body["discordDm"] = discord == .dm ? .bool(true) : nil
    body["keepFinishedRuns"] = keepFinishedRuns ? .bool(true) : nil
    body["script"] = script.map(JSONValue.string)
    body["scriptTimeoutMinutes"] = script == nil ? nil : .number(Double(scriptMinutes))
    body["model"] = model?.json
    body["fast"] = fast ? .bool(true) : nil
    body["sandboxed"] = sandboxed ? .bool(true) : nil

    if editsSchedule { body["schedule"] = schedule.json }

    return body
  }

  public static func calendar(_ identifier: String) -> Calendar? {
    guard let zone = TimeZone(identifier: identifier) else { return nil }

    var calendar = Calendar(identifier: .gregorian)

    calendar.timeZone = zone

    return calendar
  }

  public static func wallClock(_ date: Date, calendar: Calendar = .current) -> String {
    let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)

    return String(
      format: "%04d-%02d-%02dT%02d:%02d", parts.year ?? 0, parts.month ?? 1, parts.day ?? 1, parts.hour ?? 0,
      parts.minute ?? 0)
  }

  public static func date(wallClock text: String, calendar: Calendar = .current) -> Date? {
    let numbers = text.split(whereSeparator: { "-T:".contains($0) }).compactMap { Int($0) }

    guard numbers.count == 5 else { return nil }

    return calendar.date(
      from: DateComponents(
        year: numbers[0], month: numbers[1], day: numbers[2], hour: numbers[3], minute: numbers[4]))
  }
}

struct CronLimits: Decodable, Sendable {
  struct Bounds: Decodable, Sendable {
    let min: Int
    let max: Int

    var range: ClosedRange<Int> { min...max }
  }

  struct ScriptMinutes: Decodable, Sendable {
    let min: Int
    let max: Int
    let `default`: Int

    var range: ClosedRange<Int> { min...max }
  }

  struct Draft: Decodable, Sendable {
    let kind: CronDraft.Kind
    let days: [Int]
    let time: String
    let day: Int
    let every: Int
    let unit: CronSchedule.Unit
  }

  let maxTimes: Int
  let minutes: Bounds
  let hours: Bounds
  let scriptMinutes: ScriptMinutes
  let draft: Draft
}
