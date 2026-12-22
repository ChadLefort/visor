import Testing

@testable import VisorKit

private struct PlaceholderCases: Decodable {
  struct NewChat: Decodable {
    let hour: Int
    let project: String?
    let roll: Double
    let text: String
  }

  struct Reply: Decodable {
    let roll: Double
    let text: String
  }

  let newChat: [NewChat]
  let reply: [Reply]
}

@Test func theComposerAsksAsTheWebDoes() throws {
  let cases: PlaceholderCases = try sharedFixture("packages/shared/src/composer/placeholders.fixtures.json")

  try #require(!cases.newChat.isEmpty && !cases.reply.isEmpty)

  for test in cases.newChat {
    #expect(ComposerPlaceholder.newChat(hour: test.hour, project: test.project, roll: test.roll) == test.text)
  }

  for test in cases.reply { #expect(ComposerPlaceholder.reply(roll: test.roll) == test.text) }
}
