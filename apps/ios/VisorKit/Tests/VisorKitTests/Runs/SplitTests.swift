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

private func stage(_ id: String, enabled: Bool = true, lane: Bool = false) -> JSONValue {
  var stage: [String: JSONValue] = ["id": .string(id), "name": .string(id.capitalized), "enabled": .bool(enabled)]

  if lane { stage["lane"] = .string("split") }

  return .object(stage)
}

private let settings: [String: JSONValue] = [
  "workflow": .object([
    "stages": .array([
      stage("research"), stage("split", lane: true), stage("implement"), stage("validate", enabled: false),
      stage("review"), stage("publish"),
    ])
  ]),
  "workflows": .array([
    .object([
      "id": .string("quick"), "name": .string("Quick"), "stages": .array([stage("research"), stage("implement")]),
    ])
  ]),
]

@Test func runsStopOnlyAfterEnabledStagesOutsideTheSplitLane() {
  let workflows = RunWorkflows(settings: settings)

  #expect(workflows.stopStages(nil)?.map(\.id) == ["research", "implement", "review", "publish"])
  #expect(workflows.stopStages("quick")?.map(\.id) == ["research", "implement"])
  #expect(workflows.stopStages("gone")?.map(\.id) == workflows.stopStages(nil)?.map(\.id))
}

@Test func aRunCarriesOnToTheStagesAfterTheOneItStoppedAfter() {
  let workflows = RunWorkflows(settings: settings)

  #expect(workflows.laterStages(nil, after: "implement")?.map(\.id) == ["review", "publish"])
  #expect(workflows.laterStages(nil, after: "publish")?.isEmpty == true)
}

@Test func withoutSavedWorkflowsTheShippedOnesAreOffered() throws {
  let unsaved: [String: JSONValue] = ["workflow": settings["workflow"] ?? .null]
  let shipped = try #require(Contract.shared.shippedWorkflows.first)
  let id = try #require(shipped["id"]?.string)
  let workflows = RunWorkflows(settings: unsaved)

  #expect(workflows.choices.map(\.id) == ["default", id])
  #expect(workflows.stopStages(id)?.map(\.id) == shipped["stages"]?.array?.compactMap { $0["id"]?.string })
  #expect(workflows.stopStages("default")?.isEmpty == false)

  var none = unsaved

  none["workflows"] = .array([])
  #expect(RunWorkflows(settings: none).choices.map(\.id) == ["default"])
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

@Test func workflowsAreNamedFromSettingsWithTheDefaultFirst() {
  let workflows = RunWorkflows(settings: settings)

  #expect(workflows.choices.map(\.id) == ["default", "quick"])
  #expect(workflows.name(of: "quick") == "Quick")
  #expect(workflows.name(of: "gone") == nil)
}
