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

@Test func newPartsTakeAnIdFromTheirTitleThatIsntTaken() {
  #expect(SplitLine.newId("  Load test: the API!  ", taken: []) == "load-test-the-api")
  #expect(SplitLine.newId("Docs", taken: ["docs", "docs-2"]) == "docs-3")
  #expect(SplitLine.newId("!!!", taken: []) == "part")
  #expect(SplitLine.newId(String(repeating: "a", count: 33) + " b", taken: []) == String(repeating: "a", count: 33))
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
