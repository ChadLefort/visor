import Foundation

public enum ISO8601 {
  // ISO8601DateFormatter is thread-safe, as Apple documents. The format styles drop a "+01:00"
  // offset when parsing, so they're not used here.
  nonisolated(unsafe) private static let precise = formatter([.withInternetDateTime, .withFractionalSeconds])
  nonisolated(unsafe) private static let whole = formatter([.withInternetDateTime])
  nonisolated(unsafe) private static let zoneless = formatter([.withFullDate, .withTime, .withColonSeparatorInTime])

  private static func formatter(_ options: ISO8601DateFormatter.Options) -> ISO8601DateFormatter {
    let formatter = ISO8601DateFormatter()

    formatter.formatOptions = options

    return formatter
  }

  public static func date(_ text: String) -> Date? {
    precise.date(from: text) ?? whole.date(from: text) ?? zoneless.date(from: text)
  }

  public static func day(_ text: String) -> Date? {
    let parts = text.split(separator: "-").compactMap { Int($0) }

    guard parts.count == 3 else { return nil }

    return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }

  public static func day(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)

    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  public static func string(_ date: Date) -> String {
    precise.string(from: date)
  }
}

extension Date {
  public var ago: String { formatted(.relative(presentation: .named)) }
}
