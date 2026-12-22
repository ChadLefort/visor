import Foundation

public struct UsageReadingWords: Decodable, Sendable {
  struct Cli: Decodable, Sendable {
    let at: String
    let unknown: String
  }

  public static var shared: UsageReadingWords { Contract.shared.usageWords }

  let summary: [String: String]
  let unavailable: [String: String]
  let unexplained: String
  let cli: Cli
  let reasons: [String: String]
  public let unread: String
  public let loading: String
  public let refreshFailed: String
  public let signIn: String
  let failedFor: String
  let failed: String
  public let notConfigured: String
  public let noLimits: String

  public func failed(_ reason: String?) -> String {
    reason.map { failedFor.replacing("{reason}", with: $0) } ?? failed
  }
}

public enum UsageLabels {
  public static func tokens(_ value: Double) -> String {
    value.formatted(
      .number.notation(.compactName).precision(.fractionLength(0...1)).rounded(rule: .toNearestOrAwayFromZero)
        .locale(Locale(identifier: "en_US")))
  }

  public static func stale(observedAt: String?, now: Date = .now) -> String {
    guard let observed = observedAt.flatMap(ISO8601.date) else {
      return "Couldn't refresh, showing older limits"
    }

    let minutes = max(1, Int(floor(now.timeIntervalSince(observed) / 60)))

    return "Couldn't refresh, showing limits from \(ageText(minutes))"
  }

  private static func ageText(_ minutes: Int) -> String {
    if minutes < 60 { return "\(minutes) min ago" }

    let hours = minutes / 60

    if hours < 24 { return "\(hours) hr ago" }

    let days = hours / 24

    return days == 1 ? "1 day ago" : "\(days) days ago"
  }
}
