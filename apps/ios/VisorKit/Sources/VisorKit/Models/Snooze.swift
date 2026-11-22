import Foundation

/// A snooze a conversation's menu offers, as the web's `SNOOZE_PRESETS` and `snoozeTime` have them:
/// hours from now, or the morning of the next workday or Monday.
public struct SnoozePreset: Decodable, Sendable, Identifiable {
  public let id: String
  public let label: String
  let hours: Double?
  let next: String?

  public static var all: [SnoozePreset] { Contract.shared.snooze.presets }

  /// When it ends, from `now` in `calendar`'s time zone.
  public func until(from now: Date = .now, calendar: Calendar = .current) -> Date {
    if let hours { return now.addingTimeInterval(hours * 3600) }

    var day = calendar.startOfDay(for: now)

    repeat {
      day = calendar.date(byAdding: .day, value: 1, to: day) ?? day
    } while !wakes(on: calendar.component(.weekday, from: day))

    return calendar.date(bySettingHour: Contract.shared.snooze.morningHour, minute: 0, second: 0, of: day) ?? day
  }

  // Weekdays as Calendar numbers them, Sunday 1 to Saturday 7.
  private func wakes(on weekday: Int) -> Bool { next == "monday" ? weekday == 2 : !(weekday == 1 || weekday == 7) }
}

struct SnoozeRules: Decodable, Sendable {
  let presets: [SnoozePreset]
  let morningHour: Int
}
