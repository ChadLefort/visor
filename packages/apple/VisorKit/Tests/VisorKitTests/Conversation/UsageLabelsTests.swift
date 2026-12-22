import Foundation
import Testing

@testable import VisorKit

private struct UsageLabelFixtures: Decodable {
  struct Tokens: Decodable {
    let tokens: Double
    let label: String
  }

  let tokens: [Tokens]
}

@Test func shortensTokensMatchingSharedFixtures() throws {
  let fixtures: UsageLabelFixtures = try sharedFixture("packages/shared/src/models/usage-labels.fixtures.json")

  try #require(!fixtures.tokens.isEmpty)

  for item in fixtures.tokens { #expect(UsageLabels.tokens(item.tokens) == item.label, "\(item.tokens)") }
}

@Test func showsAnAccountsAmountsAndResetsAsTheServerWordsThem() throws {
  let json = #"""
    {"state":"ready","providerId":"anthropic","account":{"label":"Anthropic","status":"success",
    "limits":[{"label":"Extra usage","percentage":60,"resetText":"↻ Dec 1","amountLabel":"$6.00 of $10.00 used"},
    {"label":"Weekly limit","percentage":40}],
    "readings":[{"label":"Balance","value":12.5,"unit":"usd","valueLabel":"$12.50"}]},"primary":null}
    """#
  let account = try #require(try JSONDecoder().decode(ProviderUsage.self, from: Data(json.utf8)).account)

  #expect(account.limits?.map(\.amountLabel) == ["$6.00 of $10.00 used", nil])
  #expect(account.limits?.map(\.resetText) == ["↻ Dec 1", nil])
  #expect(account.readings?.map(\.valueLabel) == ["$12.50"])
}
