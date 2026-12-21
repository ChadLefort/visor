import Foundation
import Testing

@testable import VisorKit

@Test func readsTheUsageHistoryTheServerSends() throws {
  let json = """
    {"range":"30d","days":["2026-12-18","2026-12-19"],
     "totals":{"cost":120,"previousCost":100,"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},
       "cacheHitPercent":89,"conversations":3},
     "providers":[{"provider":"anthropic","label":"Anthropic","spend":{"cost":120,"previousCost":100,
       "tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},"conversations":3},"dailyCost":[50,70]}]}
    """
  let history = try JSONDecoder().decode(UsageHistory.self, from: Data(json.utf8))

  #expect(history.totals.tokens.total == 10)
  #expect(history.totals.changePercent == 20)
  #expect(history.totals.change(over: 30) == "+20% on the 30 days before")
  #expect(history.totals.cacheHits == "89%")
  #expect(history.providers.first?.dailyCost == [50, 70])
  #expect(UsageRange.standard.days == 30)
}

@Test func namesALimitsWindowAsTheDesktopDoes() throws {
  let json = """
    {"label":"Weekly limit","kind":"window","windowMinutes":10080,"percentage":50,
     "resetAt":"2026-12-22T00:00:00.000Z"}
    """
  let limit = try JSONDecoder().decode(ProviderUsage.Limit.self, from: Data(json.utf8))
  let now = try #require(ISO8601.date("2026-12-18T00:00:00.000Z"))

  #expect(limit.windowName == "Weekly")
  #expect(limit.window == .calendar)
  #expect(limit.fullAt(now) == ISO8601.date("2026-12-21T00:00:00.000Z"))
}

@Test func saysHowManyResetsAreBanked() throws {
  let banked = try JSONDecoder().decode(
    ProviderUsage.Banked.self, from: Data(#"{"count":2,"expiresLabel":"01-02 2:10 AM"}"#.utf8))

  #expect(banked.label == "↻ 2 banked resets · expires Jan 2, 2:10 AM")
}
