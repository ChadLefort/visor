import Testing
import VisorKit

private struct VoiceRoleFixtures: Decodable {
  struct Case: Decodable {
    let name: String
    let settled: Bool
    let messages: [Message]
    let roles: [[String]]
  }

  let cases: [Case]
}

@Test func givesEachReplyItsVoice() throws {
  let fixtures: VoiceRoleFixtures = try sharedFixture("packages/shared/src/speech/voice-roles.fixtures.json")

  for item in fixtures.cases {
    let roles = VoiceRoles(item.messages, settled: item.settled)
    let expected = Dictionary(uniqueKeysWithValues: item.roles.map { ($0[0], $0[1]) })

    #expect(roles.roles.mapValues(\.rawValue) == expected, "\(item.name)")
  }
}

@Test func theLatestVoiceTurnsReplyIsTheOneToSpeak() throws {
  let fixtures: VoiceRoleFixtures = try sharedFixture("packages/shared/src/speech/voice-roles.fixtures.json")
  let first = try #require(fixtures.cases.first)

  #expect(VoiceRoles(first.messages, settled: true).reply == "6")
  #expect(VoiceRoles(first.messages, settled: false).reply == nil)
}
