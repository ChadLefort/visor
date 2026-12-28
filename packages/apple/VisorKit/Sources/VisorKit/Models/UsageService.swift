import Foundation

public enum UsageService {
  public static let root = QueryKey("usage")

  public static func history(_ range: UsageRange) -> Query<UsageHistory> {
    .get(
      root.appending("history", range.id), VisorClient.path("/api/usage/history", ["range": range.id]),
      every: Contract.shared.queryTiming.usage.every)
  }

  public static func history(of provider: String, _ range: UsageRange) -> Query<UsageProviderHistory> {
    .get(
      root.appending("history", range.id, provider),
      VisorClient.path("/api/usage/history/\(VisorClient.escape(provider))", ["range": range.id]),
      every: Contract.shared.queryTiming.usage.every)
  }

  public static func copilotCredits(for provider: String, _ range: UsageRange) -> Query<CopilotCredits>? {
    guard provider == "github-copilot" else { return nil }

    return .get(
      root.appending("history", range.id, "copilot-credits"),
      VisorClient.path("/api/usage/copilot/credits", ["range": range.id]))
  }
}
