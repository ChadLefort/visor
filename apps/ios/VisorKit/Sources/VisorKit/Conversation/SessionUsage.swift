import Foundation

public struct SessionUsage: Decodable, Sendable, Hashable {
  public struct Model: Decodable, Sendable, Hashable, Identifiable {
    public let provider: String
    public let modelId: String
    public let tokens: Double
    public let costLabel: String?

    public var id: String { "\(provider)/\(modelId)" }
  }

  public let input: Double
  public let output: Double
  public let cacheRead: Double
  public let cacheWrite: Double
  public let reasoning: Double?
  public let costLabel: String?
  public let cacheHitPercent: Double?
  public let models: [Model]

  public static func tokens(_ value: Double) -> String {
    value.formatted(
      .number.notation(.compactName).precision(.fractionLength(0...1)).rounded(rule: .toNearestOrAwayFromZero)
        .locale(Locale(identifier: "en_US")))
  }
}
