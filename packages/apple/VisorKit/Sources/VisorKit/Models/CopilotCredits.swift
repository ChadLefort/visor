import Foundation

public struct CopilotCredits: Decodable, Sendable, Hashable {
  public struct Model: Decodable, Sendable, Hashable {
    public let name: String
    public let daily: [Double]
  }

  public let days: [String]
  public let models: [Model]
  public let note: String?
}

extension UsageLabels {
  public static func credits(_ value: Double) -> String {
    value.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "en_US")))
  }
}
