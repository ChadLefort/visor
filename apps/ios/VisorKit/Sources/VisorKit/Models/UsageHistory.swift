import Foundation

public struct UsageRange: Hashable, Sendable, Identifiable {
  struct Rules: Decodable, Sendable {
    let ranges: [String]
    let range: String
    let days: [String: Int]
  }

  public let id: String

  public var days: Int { Contract.shared.usageHistory.days[id] ?? 0 }

  public static var all: [UsageRange] { Contract.shared.usageHistory.ranges.map(UsageRange.init) }

  public static var standard: UsageRange { UsageRange(id: Contract.shared.usageHistory.range) }
}

public struct UsageTokens: Decodable, Sendable, Hashable {
  public let input: Double
  public let output: Double
  public let cacheRead: Double
  public let cacheWrite: Double

  public var total: Double { input + output + cacheRead + cacheWrite }
}

public struct UsageSpend: Decodable, Sendable, Hashable {
  public let cost: Double
  public let previousCost: Double
  public let tokens: UsageTokens
  public let cacheHitPercent: Double?
  public let conversations: Int

  public var changePercent: Int? {
    previousCost > 0 ? Int(((cost - previousCost) / previousCost * 100).rounded()) : nil
  }

  public func change(over days: Int) -> String? {
    changePercent.map { "\($0 > 0 ? "+" : "")\($0)% on the \(days) days before" }
  }

  public var cacheHits: String { cacheHitPercent.map { "\(Int($0.rounded()))%" } ?? "None" }
}

public struct UsageModel: Decodable, Sendable, Hashable, Identifiable {
  public let provider: String
  public let modelId: String
  public let name: String
  public let cost: Double
  public let tokens: UsageTokens
  public let cacheHitPercent: Double?
  public let conversations: Int
  public let share: Double
  public let dailyCost: [Double]

  public var id: String { modelId }
}

public struct UsageHistory: Decodable, Sendable, Hashable {
  public struct Provider: Decodable, Sendable, Hashable, Identifiable {
    public let provider: String
    public let label: String
    public let spend: UsageSpend
    public let dailyCost: [Double]

    public var id: String { provider }
  }

  public let range: String
  public let days: [String]
  public let totals: UsageSpend
  public let topModel: UsageModel?
  public let providers: [Provider]
}

public struct UsageProviderHistory: Decodable, Sendable, Hashable {
  public struct Busiest: Decodable, Sendable, Hashable {
    public let day: String
    public let cost: Double
  }

  public struct Place: Decodable, Sendable, Hashable, Identifiable {
    public let kind: String
    public let name: String
    public let key: String?
    public let cost: Double

    public var id: String { "\(kind):\(key ?? name)" }
    public var isProject: Bool { kind == "project" }
  }

  public let provider: String
  public let label: String
  public let range: String
  public let days: [String]
  public let totals: UsageSpend
  public let busiest: Busiest?
  public let models: [UsageModel]
  public let dailyTokens: [String: [Double]]
  public let places: [Place]
}

extension UsageLabels {
  public static func cost(_ value: Double) -> String {
    value > 0 && value < 0.01 ? "<$0.01" : value.formatted(.currency(code: "USD").locale(Locale(identifier: "en_US")))
  }
}

extension ProviderUsage.Limit {
  public enum Window: Sendable {
    case clock, calendar, credits, gauge
  }

  public var window: Window {
    if let windowMinutes { return windowMinutes < 24 * 60 ? .clock : .calendar }

    return kind == "extra" || kind == "credits" ? .credits : .gauge
  }

  public func fullAt(_ now: Date) -> Date? {
    guard let percentage, percentage > 0, percentage < 100, let windowMinutes,
      let reset = resetAt.flatMap(ISO8601.date)
    else { return nil }

    let opened = reset.addingTimeInterval(-Double(windowMinutes) * 60)

    guard now > opened, now < reset else { return nil }

    let full = opened.addingTimeInterval(now.timeIntervalSince(opened) * 100 / percentage)

    return full < reset ? full : nil
  }

  public var windowName: String {
    label.replacing(/\ (limit|window)$/.ignoresCase(), with: "")
  }
}

extension ProviderUsage.Banked {
  public var label: String {
    let resets = count == 1 ? "reset" : "resets"
    let expires = expiresLabel.flatMap(Self.date).map { " · expires \($0)" } ?? ""

    return "↻ \(count) banked \(resets)\(expires)"
  }

  private static func date(_ label: String) -> String? {
    guard let match = label.wholeMatch(of: /(\d{2})-(\d{2}) (\d{1,2}):(\d{2}) ([AP]M)/),
      let month = Int(match.1), (1...12).contains(month)
    else { return nil }

    var calendar = Calendar(identifier: .gregorian)

    calendar.locale = Locale(identifier: "en_US")

    let name = calendar.shortMonthSymbols[month - 1]

    return "\(name) \(Int(match.2) ?? 0), \(match.3):\(match.4) \(match.5)"
  }
}

extension VisorClient {
  public func usageHistory(_ range: UsageRange) async throws -> UsageHistory {
    try await get(Self.path("/api/usage/history", ["range": range.id]))
  }

  public func usageHistory(of provider: String, _ range: UsageRange) async throws -> UsageProviderHistory {
    try await get(Self.path("/api/usage/history/\(Self.escape(provider))", ["range": range.id]))
  }
}
