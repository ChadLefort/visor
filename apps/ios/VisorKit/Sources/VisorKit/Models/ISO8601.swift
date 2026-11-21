import Foundation

/// ISO 8601 dates with or without fractional seconds, as the server writes them.
public enum ISO8601 {
  public static func date(_ text: String) -> Date? {
    (try? Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
      ?? (try? Date(text, strategy: .iso8601))
  }

  /// An instant as the server's schemas take it, in UTC with milliseconds: `2026-11-21T07:00:00.000Z`.
  public static func string(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()

    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    return formatter.string(from: date)
  }
}
