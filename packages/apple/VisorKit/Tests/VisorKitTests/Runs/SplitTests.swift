import Foundation
import Testing

@testable import VisorKit

@Test func splitLinesGoBackAsTheyCame() throws {
  let sent = #"""
    {"id":"api","title":"API timeout","brief":"Retry slow calls.","project":"/code/api","chat":true,"workflow":"quick","model":{"provider":"anthropic","modelId":"claude","thinkingLevel":"high"},"instance":"https://studio.local","stopsAfter":"validate"}
    """#
  let line = try JSONDecoder().decode(SplitLine.self, from: Data(sent.utf8))
  let back = try JSONSerialization.jsonObject(with: try JSONEncoder().encode(line)) as? NSDictionary
  let original = try JSONSerialization.jsonObject(with: Data(sent.utf8)) as? NSDictionary

  #expect(back == original)
}

@Test func unsetSplitFieldsAreLeftOutRatherThanSentAsNull() throws {
  let line = SplitLine(id: "docs", title: "Docs", brief: "Write them.")
  let back = try JSONSerialization.jsonObject(with: try JSONEncoder().encode(line)) as? [String: Any]

  #expect(back?.keys.sorted() == ["brief", "id", "title"])
}

private struct LineIdCase: Decodable, Sendable {
  let title: String
  let taken: [String]
  let id: String
}

@Test(arguments: try sharedFixture("packages/shared/src/workflow/split-line-ids.fixtures.json", as: [LineIdCase].self))
private func newPartsTakeAnIdFromTheirTitleThatIsntTaken(_ item: LineIdCase) {
  #expect(SplitLine.newId(item.title, taken: Set(item.taken)) == item.id, "\(item.title)")
}

private struct SplitWordsCase: Decodable, Sendable {
  let chat: Bool
  let more: Bool
  let count: Int
  let title: String
  let start: String
}

@Test(arguments: try sharedFixture("packages/shared/src/workflow/split-words.fixtures.json", as: [SplitWordsCase].self))
private func aSplitNamesItselfAndCountsWhatItsStartAdds(_ item: SplitWordsCase) throws {
  let run = #"{"key":"run","title":"Run","state":"working"}"#
  let split = try JSONDecoder().decode(
    Split.self,
    from: Data(#"{"mode":"\#(item.chat ? "chat" : "split")","runs":[\#(item.more ? run : "")]}"#.utf8))

  #expect(split.heading == item.title)
  #expect(split.startLabel(item.count) == item.start)
}

private let workflows = try? JSONDecoder().decode(
  RunWorkflows.self,
  from: Data(
    #"""
    {"workflows":[{"id":"default","name":"Default","stops":[{"id":"research","name":"Research"},{"id":"review","name":"Review"}]},
    {"id":"quick","name":"Quick","stops":[{"id":"research","name":"Research"}]}]}
    """#.utf8))

@Test func aRunStopsAfterTheStagesTheServerNamesForItsWorkflow() throws {
  let workflows = try #require(workflows)

  #expect(workflows.stopStages("quick")?.map(\.id) == ["research"])
  #expect(workflows.stopStages(nil)?.map(\.id) == ["research", "review"])
  #expect(workflows.stopStages("gone")?.map(\.id) == ["research", "review"])
}

@Test func aPartRunsAsAChatOrANamedWorkflowAndBackToItsProjects() {
  var line = SplitLine(id: "docs", title: "Docs", brief: "Write them.")

  line.runsAs = .workflow("quick")
  #expect(line.workflow == "quick" && line.chat == nil)

  line.runsAs = .chat
  #expect(line.chat == true && line.workflow == nil && line.runsAs == .chat)

  line.runsAs = .auto
  #expect(line.chat == nil && line.workflow == nil)
}

@Test func workflowsAreNamedAsTheServerNamesThem() throws {
  let workflows = try #require(workflows)

  #expect(workflows.choices.map(\.id) == ["default", "quick"])
  #expect(workflows.name(of: "quick") == "Quick")
  #expect(workflows.name(of: "gone") == nil)
}

@Test func theStopAWorkflowPublishesAtOpensAPullRequest() throws {
  let workflow = try JSONDecoder().decode(
    RunWorkflows.Workflow.self,
    from: Data(
      #"{"id":"d","name":"D","stops":[{"id":"qa","name":"QA"}],"defaultStop":"qa","pullRequestStops":["publish"]}"#.utf8
    ))

  #expect(workflow.defaultStop == "qa")
  #expect(workflow.opensPullRequest("publish"))
  #expect(!workflow.opensPullRequest("qa"))
}

@Test func whatWasTypedStaysWhileTheServerEchoesItAndGivesWayToANewProposal() {
  let proposed = SplitEdit(lines: [SplitLine(id: "a", title: "A", brief: "First.")])
  let typed = SplitEdit(lines: [SplitLine(id: "a", title: "A ", brief: "Second.")])
  var draft = ProposalDraft<SplitEdit>()

  #expect(draft.edit(over: proposed) == proposed)

  draft.change(to: typed, over: proposed)
  #expect(draft.edit(over: proposed) == typed)

  draft.sends(typed, over: proposed)
  #expect(draft.edit(over: typed.trimmed) == typed)

  let other = SplitEdit(lines: [SplitLine(id: "b", title: "B", brief: "Another.")])

  #expect(draft.edit(over: other) == other)
}

@Test func anInstanceSaysWhetherARunCanStartThere() throws {
  let answer = try JSONDecoder().decode(
    RunInstances.self,
    from: Data(
      #"{"instances":[{"url":"https://a.test","start":{"state":"blocked","text":"No clone."}},{"url":"https://b.test"}]}"#
        .utf8))

  #expect(answer.instances[0].start?.blocked == true)
  #expect(answer.instances[0].start?.text == "No clone.")
  #expect(answer.instances[1].start == nil)
}
