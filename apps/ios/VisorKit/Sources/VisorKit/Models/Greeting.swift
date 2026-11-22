import Foundation

/// The hours a greeting turns to afternoon and to evening, in local time, as the web's `GREETING_HOURS`.
struct GreetingHours: Decodable, Sendable {
  let afternoon: Int
  let evening: Int
}

public enum Greeting {
  /// The part of the day a greeting names at a local hour, as the web's `dayPart`.
  public static func dayPart(_ hour: Int) -> String {
    let hours = Contract.shared.greetingHours

    if hour < hours.afternoon { return "Morning" }

    return hour < hours.evening ? "Afternoon" : "Evening"
  }
}
