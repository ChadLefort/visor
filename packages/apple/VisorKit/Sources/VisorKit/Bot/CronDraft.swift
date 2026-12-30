import Foundation

public struct CronDraft: Sendable, Hashable {
  public enum Kind: String, Sendable, CaseIterable, Decodable {
    case once, weekly, monthly, interval
  }

  public enum Discord: String, Sendable, CaseIterable {
    case off, channel, dm
  }

  public enum ReuseChat: String, Sendable, CaseIterable {
    case new, today, unresolved
  }

  public static var minuteRange: ClosedRange<Int> { Contract.shared.crons.minutes.range }
  public static var hourRange: ClosedRange<Int> { Contract.shared.crons.hours.range }
  public static var monthDayRange: ClosedRange<Int> { Contract.shared.crons.monthDays.range }
  public static var maxName: Int { Contract.shared.crons.maxName }
  public static var maxTimes: Int { Contract.shared.crons.maxTimes }
  public static var scriptMinutesRange: ClosedRange<Int> { Contract.shared.crons.scriptMinutes.range }
  public static var defaultScriptMinutes: Int { Contract.shared.crons.scriptMinutes.default }
  static var defaults: CronLimits.Draft { Contract.shared.crons.draft }
  static var discordTargets: [String: [String: Bool]] { Contract.shared.crons.discordTargets }
  static var discordFlags: Set<String> { Set(discordTargets.values.flatMap(\.keys)) }

  public static var defaultThinking: ThinkingLevel { Contract.shared.cronThinkingLevel }

  public var thinking: ThinkingLevel { model?.thinking ?? Self.defaultThinking }

  public mutating func choose(_ option: ModelOption, thinking wanted: ThinkingLevel? = nil) {
    model = ChosenModel(option, wanting: wanted ?? thinking)
  }

  public func projects(among projects: [Project]) -> [String] {
    let known = projects.map(\.path)

    return known + [project].compactMap { $0 }.filter { !known.contains($0) }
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
  public var reportOnly = false
  public var reuseChat = ReuseChat.new
  public var script: String?
  public var scriptMinutes = Self.defaultScriptMinutes
  public var model: ChosenModel?
  public var fast = false
  public var inVm: Bool?
  public private(set) var context: [String: JSONValue]?
  public let timeZone: String
  public let editsSchedule: Bool

  // oxlint-disable-next-line visor/comments -- SwiftUI runs a button again for a click that lands before its row is redrawn
  /// Keeps one time, and ignores a second fast click on a row that's already gone.
  public mutating func removeTime(at index: Int) {
    if times.count > 1, times.indices.contains(index) { times.remove(at: index) }
  }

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
    reportOnly = cron.stored["reportOnly"]?.bool == true
    reuseChat = cron.stored["reuseChat"]?.string.flatMap(ReuseChat.init) ?? .new
    script = cron.stored["script"]?.string
    scriptMinutes = cron.stored["scriptTimeoutMinutes"]?.number.map { Int($0) } ?? Self.defaultScriptMinutes
    model = ChosenModel(cron.stored["model"])
    fast = cron.stored["fast"]?.bool == true
    inVm = cron.stored["inVm"]?.bool == true
    context = cron.stored["context"]?.object

    discord = Discord.allCases.first { Self.stores(cron.stored, target: $0) } ?? .off

    use(cron.schedule)
  }

  public init(_ template: CronTemplate, discord: Discord = .off) {
    self.init(nil)

    name = template.name
    prompt = template.prompt
    self.discord = discord
    use(CronSchedule(template.schedule))
  }

  public init(_ item: ScheduledItem, now: Date = .now) {
    self.init(nil, now: now, zone: item.zone)

    name = String(item.name.prefix(Self.maxName))
    context = item.context
    enabled = false
    kind = .once

    if let due = item.at { at = Self.wallClock(due, calendar: Self.calendar(timeZone) ?? .current) }
  }

  private mutating func use(_ schedule: CronSchedule?) {
    switch schedule {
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

    if script != nil, !Self.scriptMinutesRange.contains(scriptMinutes) {
      return
        "Use whole minutes from \(Self.scriptMinutesRange.lowerBound) to \(Self.scriptMinutesRange.upperBound) for the script time limit."
    }

    guard editsSchedule else { return nil }

    if let problem = schedule.problem { return Contract.shared.crons.problems[problem] ?? problem }

    guard kind == .once, enabled,
      let date = Self.date(wallClock: at, calendar: Self.calendar(timeZone) ?? Calendar.current), date <= now
    else { return nil }

    return "Pick a time in the future."
  }

  public func body(for cron: Cron?) -> [String: JSONValue] {
    let editFields = Set(Contract.shared.crons.editFields)
    var body = (cron?.stored ?? ["timeZone": .string(timeZone)]).filter { editFields.contains($0.key) }

    body["name"] = .string(name.trimmingCharacters(in: .whitespacesAndNewlines))
    body["prompt"] = .string(prompt)
    body["enabled"] = .bool(enabled)
    body["project"] = project.map(JSONValue.string)
    body["context"] = context.map(JSONValue.object)

    for flag in Self.discordFlags { body[flag] = nil }

    for (flag, on) in Self.discordTargets[discord.rawValue] ?? [:] { body[flag] = .bool(on) }

    body["keepFinishedRuns"] = keepFinishedRuns ? .bool(true) : nil
    body["reportOnly"] = reportOnly ? .bool(true) : nil
    body["reuseChat"] = reuseChat == .new ? nil : .string(reuseChat.rawValue)
    body["script"] = script.map(JSONValue.string)
    body["scriptTimeoutMinutes"] = script == nil ? nil : .number(Double(scriptMinutes))
    body["model"] = model?.json
    body["fast"] = fast ? .bool(true) : nil
    body["inVm"] = inVm.map(JSONValue.bool)

    if editsSchedule { body["schedule"] = schedule.json }

    return body
  }

  private static func stores(_ stored: [String: JSONValue], target: Discord) -> Bool {
    let flags = discordTargets[target.rawValue] ?? [:]

    return discordFlags.allSatisfy { (stored[$0]?.bool == true) == (flags[$0] == true) }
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

  let maxName: Int
  let maxTimes: Int
  let minutes: Bounds
  let hours: Bounds
  let monthDays: Bounds
  let scriptMinutes: ScriptMinutes
  let draft: Draft
  let problems: [String: String]
  let discordTargets: [String: [String: Bool]]
  let editFields: [String]
  let runLabels: [String: String]
  let runMarks: [String: BotMark.State]
  let skippedWithReason: String
  let templates: [CronTemplate]
}
