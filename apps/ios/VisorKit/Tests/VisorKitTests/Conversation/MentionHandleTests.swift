import Testing

@testable import VisorKit

private struct HandleFixture: Decodable {
  let name: String
  let handle: String
}

@Test func mentionHandlesMatchSharedFixtures() throws {
  let fixtures: [HandleFixture] = try sharedFixture("packages/shared/src/composer/mention-handles.fixtures.json")

  try #require(!fixtures.isEmpty)

  for item in fixtures { #expect(MentionHandle.of(item.name) == item.handle, "\(item.name)") }
}
