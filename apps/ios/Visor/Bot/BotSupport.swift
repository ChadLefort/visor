import SwiftUI
import VisorKit

/// A server time as the Bot screens show it: the time today, otherwise the day and time.
enum BotTime {
  static func text(_ iso: String) -> String {
    guard let date = ISO8601.date(iso) else { return iso }

    return DayTime.text(date, otherwise: .dateTime.weekday(.abbreviated).month(.abbreviated).day().hour().minute())
  }
}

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

/// A connector as every Bot page words it: not set up, connected, or out of reach.
enum ConnectorState {
  static func text(_ connected: Bool?, as connection: String = "Connected") -> String {
    guard let connected else { return "Not set up" }

    return connected ? connection : "Can't reach it"
  }
}

/// Why a Bot page couldn't be read, over the ghost it shows until it is.
struct BotFailure: View {
  let failure: String?

  var body: some View {
    if let failure {
      ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(failure))
    }
  }
}
