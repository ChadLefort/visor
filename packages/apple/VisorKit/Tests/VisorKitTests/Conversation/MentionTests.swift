import Foundation
import Testing

@testable import VisorKit

private struct MentionCases: Decodable {
  struct Sources: Decodable {
    let instances: [LinkMember]
    let conversations: [RemoteChat]
    let models: [ModelOption]
    let agents: [StageAgent]
    let definitions: [AgentDefinition]
    let files: [String]
    let workflows: [WorkflowName]
    let councils: [CouncilFile]
  }

  struct Case: Decodable {
    let text: String
    let shown: [Shown]
  }

  struct Shown: Decodable, Equatable {
    let text: String
    let name: String
    let after: String?
  }

  struct Sent: Decodable {
    let text: String
    let shown: String
    let files: [String]
  }

  let sources: Sources
  let cases: [Case]
  let sent: [Sent]
}

extension Mention.After {
  fileprivate var word: String {
    switch self {
    case .level(let level): level.rawValue
    case .status(let status): status
    }
  }
}

struct MentionTests {
  private let fixtures: MentionCases
  private var sources = MentionSources()

  init() throws {
    fixtures = try sharedFixture("packages/shared/src/composer/mention-chips.fixtures.json")
    sources.instances = fixtures.sources.instances
    sources.remoteChats = fixtures.sources.conversations
    sources.models = fixtures.sources.models
    sources.agents = fixtures.sources.agents
    sources.definitions = fixtures.sources.definitions
    sources.files = fixtures.sources.files
    sources.workflows = fixtures.sources.workflows
    sources.councils = fixtures.sources.councils
  }

  @Test func namesWhatATextMentionsAsTheWebDoes() {
    for item in fixtures.cases {
      let shown = sources.find(in: item.text).map { found in
        MentionCases.Shown(
          text: (item.text as NSString).substring(with: found.range), name: found.mention.name,
          after: found.mention.after?.word)
      }

      #expect(shown == item.shown, "\(item.text)")
    }
  }

  @Test func aSentMessageHidesTheContentsOfItsFiles() {
    for item in fixtures.sent {
      let read = SentMessage(item.text)

      #expect(read.text == item.shown)
      #expect(read.files == item.files)
    }
  }

  @Test func aConversationsKeyIsNamedByItsSummary() {
    var sources = MentionSources()

    sources.chats = [.init(key: "TEST-428", summary: "Move the turret")]

    #expect(sources.find(in: "See @TEST-428.").map(\.mention.name) == ["Move the turret"])
  }

  @Test(arguments: [("run @claude-code/opuss now", 17, true), ("run opuss", 4, false), ("me@exampel", 3, false)])
  func spellingLeavesAMentionAlone(text: String, at: Int, inside: Bool) {
    #expect(MentionQuery.inToken(NSRange(location: at, length: 5), of: text) == inside)
  }
}
