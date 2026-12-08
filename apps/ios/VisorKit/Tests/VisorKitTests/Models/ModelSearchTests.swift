import Testing
import VisorKit

private struct ModelSearchFixtures: Decodable {
  struct Case: Decodable {
    let typed: String
    let found: String?
  }

  let models: [ModelOption]
  let cases: [Case]
}

@Test func findsTheModelAsTheWebDoes() throws {
  let fixtures: ModelSearchFixtures = try sharedFixture("packages/shared/src/models/model-search.fixtures.json")

  for item in fixtures.cases {
    #expect(ModelSearch.find(fixtures.models, typed: item.typed)?.id == item.found, "\(item.typed)")
  }
}
