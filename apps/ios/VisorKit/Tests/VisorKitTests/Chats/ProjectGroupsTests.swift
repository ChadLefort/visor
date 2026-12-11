import Testing

@testable import VisorKit

private struct NameFixture: Decodable {
  let name: String
  let path: String
  let color: String?
  let repositoryName: String
  let tone: String
}

@Test func projectNamesAndTonesMatchSharedFixtures() throws {
  let fixtures: [NameFixture] = try sharedFixture("packages/shared/src/projects/project-groups.fixtures.json")

  try #require(!fixtures.isEmpty)

  for item in fixtures {
    #expect(ProjectGroups.repositoryName(item.path) == item.repositoryName, "\(item.name)")
    #expect(ProjectGroups.tone(item.color) == item.tone, "\(item.name)")
  }
}
