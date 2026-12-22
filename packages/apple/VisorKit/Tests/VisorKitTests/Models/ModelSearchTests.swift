import Testing
import VisorKit

private struct ModelSearchFixtures: Decodable {
  struct Case: Decodable {
    let typed: String
    let found: String?
  }

  struct Mention: Decodable {
    let query: String
    let found: [String]
  }

  let models: [ModelOption]
  let cases: [Case]
  let mentions: [Mention]
  let words: [Mention]
}

@Test func findsTheModelAsTheWebDoes() throws {
  let fixtures: ModelSearchFixtures = try sharedFixture("packages/shared/src/models/model-search.fixtures.json")

  for item in fixtures.cases {
    #expect(ModelSearch.find(fixtures.models, typed: item.typed)?.id == item.found, "\(item.typed)")
  }
}

@Test func mentionsModelsAsTheWebDoes() throws {
  let fixtures: ModelSearchFixtures = try sharedFixture("packages/shared/src/models/model-search.fixtures.json")

  for item in fixtures.mentions {
    let found = fixtures.models.filter { ModelSearch.mentions($0, query: item.query) }.map(\.id)

    #expect(found == item.found, "\(item.query)")
  }
}

@Test func filtersThePickerAsTheWebDoes() throws {
  let fixtures: ModelSearchFixtures = try sharedFixture("packages/shared/src/models/model-search.fixtures.json")

  for item in fixtures.words {
    let found = fixtures.models.filter { ModelSearch.matches($0, words: item.query) }.map(\.id)

    #expect(found == item.found, "\(item.query)")
  }
}
