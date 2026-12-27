import Foundation
import Testing

@testable import VisorKit

@Test func readsTheUsageHistoryTheServerSends() throws {
  let json = """
    {"range":"30d","days":["2026-12-18","2026-12-19"],
     "totals":{"cost":120,"outsideCost":20,"previousCost":100,"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},
       "cacheHitPercent":89,"conversations":3},
     "providers":[{"provider":"anthropic","label":"Anthropic","spend":{"cost":120,"outsideCost":20,"previousCost":100,
       "tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},"conversations":3},"dailyCost":[50,70]}],
     "series":[{"provider":"anthropic","name":"Anthropic outside Visor","outside":true,"dailyCost":[0,20]}]}
    """
  let history = try JSONDecoder().decode(UsageHistory.self, from: Data(json.utf8))

  #expect(history.totals.tokens.total == 10)
  #expect(history.totals.changePercent == 20)
  #expect(history.totals.change(over: 30) == "+20% on the 30 days before")
  #expect(history.totals.cacheHits == "89%")
  #expect(history.providers.first?.dailyCost == [50, 70])
  #expect(history.totals.outsideCost == 20)
  #expect(history.series?.first?.outside == true)
  #expect(UsageRange.standard.days == 30)
}

@Test func readsTheUsageHistoryOfAServerThatOnlyCountsItsOwn() throws {
  let json = """
    {"range":"30d","days":["2026-12-19"],
     "totals":{"cost":70,"previousCost":100,"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},"conversations":3},
     "providers":[{"provider":"anthropic","label":"Anthropic","spend":{"cost":70,"previousCost":100,
       "tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4},"conversations":3},"dailyCost":[70]}]}
    """
  let history = try JSONDecoder().decode(UsageHistory.self, from: Data(json.utf8))

  #expect(history.totals.cost == 70)
  #expect(history.totals.outsideCost == nil)
  #expect(history.series == nil)
}

private struct PaceCase: Decodable {
  let name: String
  let limit: ProviderUsage.Limit
  let now: String
  let fullAt: String?
}

@Test func saysWhenALimitFillsLikeTheWeb() throws {
  let cases: [PaceCase] = try sharedFixture("apps/app/src/web/usage/usage-pace.fixtures.json")

  for item in cases {
    let now = try #require(ISO8601.date(item.now))

    #expect(item.limit.fullAt(now) == item.fullAt.flatMap(ISO8601.date), "\(item.name)")
  }
}

@Test func namesALimitsWindowAsTheDesktopDoes() throws {
  let json = """
    {"label":"Weekly limit","kind":"window","windowMinutes":10080,"percentage":50,
     "resetAt":"2026-12-22T00:00:00.000Z"}
    """
  let limit = try JSONDecoder().decode(ProviderUsage.Limit.self, from: Data(json.utf8))

  #expect(limit.windowName == "Weekly")
  #expect(limit.window == .calendar)
}

@Test func saysHowManyResetsAreBanked() throws {
  let banked = try JSONDecoder().decode(
    ProviderUsage.Banked.self, from: Data(#"{"count":2,"expiresLabel":"01-02 2:10 AM"}"#.utf8))

  #expect(banked.label == "↻ 2 banked resets · expires Jan 2, 2:10 AM")
}

@Test func formatsStaleUsageAgeAndDecodesErrorReasons() throws {
  let now = try #require(ISO8601.date("2026-12-21T12:00:00.000Z"))

  #expect(UsageLabels.stale(observedAt: nil, now: now) == "Couldn't refresh, showing older limits")
  #expect(
    UsageLabels.stale(observedAt: "2026-12-21T11:55:00.000Z", now: now)
      == "Couldn't refresh, showing limits from 5 min ago")
  #expect(
    UsageLabels.stale(observedAt: "2026-12-21T09:00:00.000Z", now: now)
      == "Couldn't refresh, showing limits from 3 hr ago")
  #expect(
    UsageLabels.stale(observedAt: "2026-12-19T12:00:00.000Z", now: now)
      == "Couldn't refresh, showing limits from 2 days ago")

  let json = """
    {"state":"ready","providerId":"anthropic","stale":true,"observedAt":"2026-12-21T11:55:00.000Z",
     "account":{"label":"Anthropic","status":"error","errorReason":"rate-limited","stale":true}}
    """
  let decoded = try JSONDecoder().decode(ProviderUsage.self, from: Data(json.utf8))

  #expect(decoded.stale == true)
  #expect(decoded.account?.stale == true)
  #expect(decoded.account?.errorReason == .rateLimited)
}
