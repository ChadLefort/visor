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
