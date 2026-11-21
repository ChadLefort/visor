import Foundation

/// A scheduled agent run, from the dashboard's `crons`. Only what the phone shows is read, so a new
/// field or schedule kind on the server never stops the dashboard decoding.
public struct Cron: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String?
  public let enabled: Bool?
  public let schedule: Schedule?
  public let nextRunAt: String?

  /// When it runs, as `CronScheduleSchema` says: once, weekly, monthly or every so often.
  public struct Schedule: Decodable, Sendable, Hashable {
    public let kind: String
    public let at: String?
    /// Counted from Sunday, like `Date.getDay()`.
    public let days: [Int]?
    public let times: [String]?
    public let day: Int?
    public let every: Int?
    public let unit: String?
  }

  public var title: String { name ?? "Untitled cron" }
  public var isEnabled: Bool { enabled ?? false }
  public var nextRun: Date? { nextRunAt.flatMap(ISO8601.date) }
}

extension Cron.Schedule {
  private static let dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

  /// The schedule in words, as `describeSchedule` in `packages/shared/src/cron-schedule.ts` writes it.
  public var summary: String {
    switch kind {
    case "once": at.flatMap(Self.once).map { "Once on \($0)" } ?? "Once"
    case "weekly": "\(Self.describe(days: days ?? [])) at \(clock)"
    case "monthly": "Monthly on the \(Self.ordinal(day ?? 1)) at \(clock)"
    case "interval": interval
    default: kind.capitalized
    }
  }

  private var clock: String { Self.list((times ?? []).sorted().map(Self.formatClock)) }

  private var interval: String {
    let unit = unit ?? "minutes"
    let every = every ?? 1

    return every == 1 ? "Every \(unit.dropLast())" : "Every \(every) \(unit)"
  }

  private static func formatClock(_ time: String) -> String {
    let parts = time.split(separator: ":").map { Int($0) ?? 0 }
    let hour = parts.first ?? 0
    let minute = parts.count > 1 ? parts[1] : 0

    return "\(hour % 12 == 0 ? 12 : hour % 12):\(String(format: "%02d", minute)) \(hour < 12 ? "AM" : "PM")"
  }

  private static func list(_ items: [String]) -> String {
    items.count < 3
      ? items.joined(separator: " and ") : "\(items.dropLast().joined(separator: ", ")) and \(items.last ?? "")"
  }

  private static func describe(days: [Int]) -> String {
    let sorted = days.sorted()

    switch sorted {
    case [0, 1, 2, 3, 4, 5, 6]: return "Every day"
    case [1, 2, 3, 4, 5]: return "Weekdays"
    case [0, 6]: return "Weekends"
    default: break
    }

    let names = sorted.filter(dayNames.indices.contains).map { dayNames[$0] }

    return names.count == 1 ? "\(names[0])s" : list(names.map { String($0.prefix(3)) })
  }

  private static func ordinal(_ day: Int) -> String {
    if (11...13).contains(day % 100) { return "\(day)th" }

    return "\(day)\([1: "st", 2: "nd", 3: "rd"][day % 10] ?? "th")"
  }

  /// One-off times are wall-clock in the cron's zone, so they read and format as UTC to stay unshifted.
  private static func once(_ value: String) -> String? {
    let parser = DateFormatter()

    parser.locale = Locale(identifier: "en_US_POSIX")
    parser.timeZone = .gmt
    parser.dateFormat = "yyyy-MM-dd'T'HH:mm"

    guard let date = parser.date(from: value) else { return nil }

    let formatter = DateFormatter()

    formatter.locale = Locale(identifier: "en_US")
    formatter.timeZone = .gmt
    formatter.dateFormat = "EEE, MMM d, yyyy, h:mm a"

    return formatter.string(from: date)
  }
}

/// Discord as the dashboard reports it, once a bot token is saved.
public struct DiscordStatus: Decodable, Sendable, Hashable {
  public let connected: Bool
  public let bot: String?
  /// Whether a home channel is set, where crons and the heartbeat post.
  public let home: Bool?
  public let error: String?
}
