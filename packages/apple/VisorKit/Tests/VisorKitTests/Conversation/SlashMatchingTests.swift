import Testing
import VisorKit

private struct SlashMatchingFixtures: Decodable {
  struct Command: Decodable {
    let name: String
    let searchOnly: Bool?
  }

  struct Case: Decodable {
    let content: String
    let matches: [String]
  }

  let commands: [Command]
  let cases: [Case]
}

@Test func listsTheCommandsMatchingWhatIsTyped() throws {
  let fixtures: SlashMatchingFixtures = try sharedFixture("packages/shared/src/composer/slash-commands.fixtures.json")

  for item in fixtures.cases {
    let matches = SlashMatching.matching(
      item.content, in: fixtures.commands, name: \.name, searchOnly: { $0.searchOnly == true })

    #expect(matches.map(\.name) == item.matches, "\(item.content)")
  }
}

@Test func recognizesSlashQueries() {
  #expect(SlashMatching.isQuery("/"))
  #expect(SlashMatching.isQuery("/in"))
  #expect(SlashMatching.isQuery("/zzz"))
  #expect(!SlashMatching.isQuery(""))
  #expect(!SlashMatching.isQuery("todo"))
  #expect(!SlashMatching.isQuery("/todo buy milk"))
  #expect(!SlashMatching.isQuery("/todo\n"))
}
