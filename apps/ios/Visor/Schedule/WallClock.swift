import Foundation

enum WallClock {
  static func date(_ text: String) -> Date {
    let parts = text.split(separator: ":").compactMap { Int($0) }

    return Calendar.current.date(
      bySettingHour: parts.first ?? 0, minute: parts.count > 1 ? parts[1] : 0, second: 0, of: .now) ?? .now
  }

  static func text(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.hour, .minute], from: date)

    return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
  }
}
