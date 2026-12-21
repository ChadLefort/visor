import Foundation

public enum TodoRun: Equatable, Sendable {
  case working(needsYou: Bool)
  case unknown
  case idle

  public init(_ work: TodoWork?) {
    switch work?.state {
    case TodoFilter.State.inProgress.rawValue: self = .working(needsYou: false)
    case TodoFilter.State.needsYou.rawValue: self = .working(needsYou: true)
    case "unknown": self = .unknown
    default: self = .idle
    }
  }
}

extension OwnerTodo {
  public var overdue: Bool { overdue(at: .now) }

  public func overdue(at now: Date) -> Bool { !done && (due.map { $0 < now } ?? false) }

  public func dueLine(time: Bool = true, now: Date = .now, calendar: Calendar = .current) -> String? {
    guard let due else { return nil }

    let moment = Self.moment(due, near: true, time: time, now: now, calendar: calendar)

    return overdue(at: now) ? "Overdue · \(moment)" : moment
  }

  public static func moment(
    _ date: Date, near: Bool, time: Bool = true, now: Date = .now, calendar: Calendar = .current
  ) -> String {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: now) ?? now
    let format = Date.FormatStyle.dateTime.month(.abbreviated).day()
    let day =
      near && calendar.isDate(date, inSameDayAs: now)
      ? "Today"
      : near && calendar.isDate(date, inSameDayAs: tomorrow)
        ? "Tomorrow"
        : date.formatted(calendar.isDate(date, equalTo: now, toGranularity: .year) ? format : format.year())

    return time ? "\(day), \(date.formatted(date: .omitted, time: .shortened))" : day
  }

  public var repeatLine: String? {
    switch TodoRepeat(schedule) {
    case .never, .custom: nil
    case .monthly: TodoRepeat.day(schedule).map { "Repeats monthly on day \($0)" } ?? "Repeats monthly"
    case let kind: "Repeats \(kind.rawValue)"
    }
  }

  public func linkedChats(_ chats: [Ticket], working: String?) -> [Ticket] {
    let keys = Set(conversationKeys ?? []).subtracting(working.map { [$0] } ?? [])

    return chats.filter { keys.contains($0.key) }
  }

  public func asksIfDone(linked: [Ticket], working: String?) -> Bool {
    !done && working == nil && !linked.isEmpty && linked.allSatisfy { $0.status == .waiting || $0.status == .completed }
  }

  public func nextRuns(_ crons: [Cron]) -> [Cron] {
    guard !(done && repeats) else { return [] }

    return crons.filter { cron in
      cron.nextRun != nil && cron.stored["context"]?["todoIds"]?.array?.contains { $0.string == seriesID } == true
    }
  }
}

extension TodoGroups {
  public static func dayLabel(_ day: Date, now: Date = .now, calendar: Calendar = .current) -> String {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: now) ?? now

    if calendar.isDate(day, inSameDayAs: tomorrow) { return "Tomorrow" }

    let format = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day()

    return day.formatted(calendar.isDate(day, equalTo: now, toGranularity: .year) ? format : format.year())
  }
}
