import Foundation

struct GreetingRules: Decodable, Sendable {
  struct Hours: Decodable, Sendable {
    let earlyMorning: Int
    let morning: Int
    let afternoon: Int
    let evening: Int
  }

  struct Thresholds: Decodable, Sendable {
    let casual: Double
    let mascot: Double
  }

  struct Template: Decodable, Sendable {
    let named: String
    let plain: String
  }

  struct TimeOfDay<Line: Decodable & Sendable>: Decodable, Sendable {
    let earlyMorning: [Line]
    let morning: [Line]
    let afternoon: [Line]
    let evening: [Line]
    let lateNight: [Line]

    func at(_ hour: Int, _ hours: Hours) -> [Line] {
      if hour < hours.earlyMorning { return lateNight }

      if hour < hours.morning { return earlyMorning }

      if hour < hours.afternoon { return morning }

      return hour < hours.evening ? afternoon : evening
    }
  }

  let hours: Hours
  let thresholds: Thresholds
  let timeOfDay: TimeOfDay<Template>
  let casual: [Template]
  let weekdays: [String: [Template]]
  let mascot: [Template]
}

public enum Greeting {
  /// Picks a greeting for the local `hour` (0...23) and `weekday` (0 = Sunday ... 6 = Saturday),
  /// matching `@visor/shared/home/greeting`.
  public static func line(
    hour: Int, weekday: Int, name: String? = nil, roll: Double = Double.random(in: 0..<1)
  ) -> String {
    let rules = Contract.shared.greetings
    let clamped = clamp(roll)
    let template: GreetingRules.Template?

    if clamped < rules.thresholds.casual {
      template = pick(rules.timeOfDay.at(hour, rules.hours), fraction: clamped / rules.thresholds.casual)
    } else if clamped < rules.thresholds.mascot {
      let pool = rules.casual + (rules.weekdays[String(weekday)] ?? [])
      let span = rules.thresholds.mascot - rules.thresholds.casual

      template = pick(pool, fraction: (clamped - rules.thresholds.casual) / span)
    } else {
      let span = 1 - rules.thresholds.mascot

      template = pick(rules.mascot, fraction: (clamped - rules.thresholds.mascot) / span)
    }

    let first = name?.split(whereSeparator: \.isWhitespace).first.map(String.init)

    guard let template else { return first.map { "Hello, \($0)" } ?? "Hello" }

    return first.map { template.named.replacingOccurrences(of: "{name}", with: $0) } ?? template.plain
  }

  static func clamp(_ roll: Double) -> Double { roll < 0 ? 0 : (roll >= 1 ? 1 - Double.ulpOfOne : roll) }

  static func pick<Option>(_ options: [Option], fraction: Double) -> Option? {
    guard !options.isEmpty else { return nil }

    let index = min(options.count - 1, max(0, Int((fraction * Double(options.count)).rounded(.down))))

    return options[index]
  }
}
