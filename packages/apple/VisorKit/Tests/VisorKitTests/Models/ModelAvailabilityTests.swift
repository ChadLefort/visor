import Testing

@testable import VisorKit

private struct AvailabilityFixtures: Decodable {
  struct Case: Decodable {
    struct Expected: Decodable {
      let kind: ModelMark.Kind
      let reason: String
    }

    let name: String
    let model: String
    let runnable: Set<String>?
    let unavailable: Expected?
  }

  let marks: [ModelMark]
  let cases: [Case]
}

@Test func marksTheModelsTheWebMarks() throws {
  let fixtures: AvailabilityFixtures = try sharedFixture(
    "packages/shared/src/models/model-availability.fixtures.json")

  for item in fixtures.cases {
    let model = try #require(ModelReference(rawValue: item.model))
    let found = ModelMark.unavailable(model, marks: fixtures.marks, runnable: item.runnable)

    #expect(found?.kind == item.unavailable?.kind, "\(item.name)")
    #expect(found?.reason == item.unavailable?.reason, "\(item.name)")
  }
}
