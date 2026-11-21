import Foundation

/// ISO 8601 instants as the server writes and reads them.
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

  /// An instant with or without fractional seconds, in UTC or with an offset. One with no zone reads
  /// as UTC.
  public static func date(_ text: String) -> Date? {
    precise.date(from: text) ?? whole.date(from: text) ?? zoneless.date(from: text)
  }

  /// An instant as the server's schemas take it, in UTC with milliseconds: `2026-11-21T07:00:00.000Z`.
  public static func string(_ date: Date) -> String {
    precise.string(from: date)
  }
}
