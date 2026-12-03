import Testing

@testable import VisorKit

private struct DescriptionCase: Decodable {
  let name: String
  let raw: String
  let markdown: String
}

@Test func writesADescriptionAsTheWebDoes() throws {
  let cases = try sharedFixture("packages/shared/src/jira/ticket-description.fixtures.json", as: [DescriptionCase].self)

  try #require(!cases.isEmpty)

  for item in cases { #expect(ADF.description(item.raw) == item.markdown, "\(item.name)") }
}
