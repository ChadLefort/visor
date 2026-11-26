import Foundation

/// The greeting rules and lines shared with the web app (`GREETINGS`).
struct GreetingRules: Decodable, Sendable {
  struct Hours: Decodable, Sendable {
    let earlyMorning: Int
    let morning: Int
    let afternoon: Int
    let evening: Int
    let lateNight: Int
  }

  struct Thresholds: Decodable, Sendable {
    let casual: Double
    let sentinel: Double
  }

  struct Template: Decodable, Sendable {
    let named: String
    let plain: String
  }

  struct TimeOfDay: Decodable, Sendable {
    let earlyMorning: [Template]
    let morning: [Template]
    let afternoon: [Template]
    let evening: [Template]
    let lateNight: [Template]
  }

  let hours: Hours
  let thresholds: Thresholds
  let timeOfDay: TimeOfDay
  let casual: [Template]
  let weekdays: [String: [Template]]
  let sentinel: [Template]
}

public enum Greeting {
  /// Picks a greeting for the local `hour` (0...23) and `weekday` (0 = Sunday ... 6 = Saturday),
  /// matching `@visor/shared/greeting`.
  public static func line(
    hour: Int, weekday: Int, name: String? = nil, roll: Double = Double.random(in: 0..<1)
  ) -> String {
    let rules = Contract.shared.greetings
    let clamped = roll < 0 ? 0 : (roll >= 1 ? 1 - Double.ulpOfOne : roll)
    let template: GreetingRules.Template?

    if clamped < rules.thresholds.casual {
      template = pick(timePool(hour, from: rules), fraction: clamped / rules.thresholds.casual)
    } else if clamped < rules.thresholds.sentinel {
      let pool = rules.casual + (rules.weekdays[String(weekday)] ?? [])
      let span = rules.thresholds.sentinel - rules.thresholds.casual

      template = pick(pool, fraction: (clamped - rules.thresholds.casual) / span)
    } else {
      let span = 1 - rules.thresholds.sentinel

      template = pick(rules.sentinel, fraction: (clamped - rules.thresholds.sentinel) / span)
    }

    let first = name?.split(whereSeparator: \.isWhitespace).first.map(String.init)

    guard let template else { return first.map { "Hello, \($0)" } ?? "Hello" }

    return first.map { template.named.replacingOccurrences(of: "{name}", with: $0) } ?? template.plain
  }

  private static func timePool(_ hour: Int, from rules: GreetingRules) -> [GreetingRules.Template] {
    let hours = rules.hours

    if hour < hours.earlyMorning || hour >= hours.lateNight { return rules.timeOfDay.lateNight }

    if hour < hours.morning { return rules.timeOfDay.earlyMorning }

    if hour < hours.afternoon { return rules.timeOfDay.morning }

    return hour < hours.evening ? rules.timeOfDay.afternoon : rules.timeOfDay.evening
  }

  private static func pick(_ options: [GreetingRules.Template], fraction: Double) -> GreetingRules.Template? {
    guard !options.isEmpty else { return nil }

    let index = min(options.count - 1, max(0, Int((fraction * Double(options.count)).rounded(.down))))

    return options[index]
  }
}
