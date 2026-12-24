import Foundation
import Testing

@testable import VisorKit

@Test func sendsKeyStepsInTheShapeTheServerReads() throws {
  let steps: [TerminalChatKeyStep] = [.paste("/model opus"), .key(.enter), .key(TerminalChatInterrupt.ctrlC.key)]
  let sent = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(steps))
  let expected = try JSONDecoder().decode(
    JSONValue.self,
    from: Data(
      #"[{"kind":"paste","text":"/model opus"},{"kind":"key","key":"enter"},{"kind":"key","key":"ctrl-c"}]"#.utf8))

  #expect(sent == expected)
}

@Test func sendsAMessageForTheChatToShowOnlyWithWhatTheOwnerWrote() throws {
  let encode = { (body: TerminalKeySteps) throws -> JSONValue in
    try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(body))
  }
  let expect = { (json: String) throws -> JSONValue in try JSONDecoder().decode(JSONValue.self, from: Data(json.utf8)) }

  #expect(
    try encode(TerminalKeySteps(steps: [.key(.enter)], message: TerminalChatSent(text: "Ship it", images: 1)))
      == expect(#"{"steps":[{"kind":"key","key":"enter"}],"message":{"text":"Ship it","images":1}}"#))
  #expect(
    try encode(TerminalKeySteps(steps: [.key(.enter)], message: nil))
      == expect(#"{"steps":[{"kind":"key","key":"enter"}]}"#))
}

// oxlint-disable-next-line visor/comments -- what the helper's fields replace
/// A ready Claude Code chat with nothing in it, where `fields` replace or add the snapshot's JSON members.
private func snapshot(_ fields: [String: Any] = [:]) throws -> TerminalChatSnapshot {
  let empty: [String: Any] = [
    "harness": "claude", "mark": "claude-code", "name": "Claude Code", "interrupt": "escape", "messages": [],
    "tools": [], "hasEarlier": false, "candidates": [], "state": "ready", "revision": 1,
  ]
  let json = try JSONSerialization.data(withJSONObject: empty.merging(fields) { $1 })

  return try JSONDecoder().decode(TerminalChatSnapshot.self, from: json)
}

@Test func readsAnInterruptOrStateItDoesNotKnow() throws {
  let chat = try snapshot(["interrupt": "ctrl-d", "state": "paused"])

  #expect(chat.interrupt == .escape)
  #expect(chat.state == .unsupported)
}

@Test func readsWhatWaitsForTheAgent() throws {
  let chat = try snapshot([
    "queued": [["id": "queued-1", "text": "Deploy too", "images": 0], ["id": "queued-2", "text": "", "images": 2]]
  ])

  #expect(chat.waiting.map(\.content.text) == ["Deploy too", "2 images"])
}

@Test func offersSendNowOnceByTheLastMessageStillQueued() throws {
  let queued: [[String: Any]] = [
    ["id": "queued-1", "text": "Deploy too", "images": 0],
    ["id": "queued-2", "text": "And tell me", "images": 0],
    ["id": "queued-3", "text": "Never mind", "images": 0, "handedBack": true],
    ["id": "sent-1", "text": "Then rest", "images": 0, "sending": true],
  ]
  let chat = try snapshot(["queued": queued, "canSendNow": true])

  #expect(chat.sendsNow == "queued-2")
  #expect(
    chat.waiting.map(\.state) == ["Queued", "Queued", "Not sent yet. Goes with your next message.", "Sending"])
  #expect(try snapshot(["queued": queued]).sendsNow == nil)
}

@Test func showsThinkingOnlyWhileNoToolRuns() throws {
  let tool: [String: Any] = ["id": "c1", "name": "Bash", "arguments": "{}", "output": ""]

  #expect(try snapshot(["status": "working"]).showsThinking)
  #expect(try !snapshot(["status": "working", "tools": [tool]]).showsThinking)
  #expect(try !snapshot(["status": "idle"]).showsThinking)
}

@Test func labelsTheSessionChipByTheSessionPicked() throws {
  let chat = try snapshot([
    "sessionId": "session-abc",
    "candidates": [
      ["id": "session-abc", "title": "  Fix bug  ", "label": "Fix bug", "updatedAt": "2026-11-26T08:00:00.000Z"],
      ["id": "session-1234567890-extra", "label": "session-1234", "updatedAt": "2026-11-25T08:00:00.000Z"],
    ],
  ])

  #expect(chat.sessionChipLabel(selectedSessionId: nil) == "Fix bug")
  #expect(chat.sessionChipLabel(selectedSessionId: "session-1234567890-extra") == "session-1234")
  #expect(chat.sessionChipLabel(selectedSessionId: "unknown-session") == "Resume")
}

@Test func resolvesProviderMarkIdFromUsageModelPrefixMarkOrHarness() throws {
  let fromUsage = try snapshot([
    "harness": "opencode", "mark": "opencode", "model": "openai/gpt-5.4",
    "providerUsage": ["state": "ready", "providerId": "anthropic"],
  ])
  let fromModelPrefix = try snapshot(["harness": "opencode", "mark": "opencode", "model": "openai/gpt-5.4"])
  let fromMark = try snapshot(["model": "claude-sonnet-4-6"])
  let fromHarness = try snapshot(["harness": "pi", "mark": "", "model": "sonnet"])

  #expect(fromUsage.providerMarkId == "anthropic")
  #expect(fromModelPrefix.providerMarkId == "openai")
  #expect(fromMark.providerMarkId == "claude-code")
  #expect(fromHarness.providerMarkId == "pi")
}

@Test func decodesUnsupportedAndCtrlCSnapshots() throws {
  let chat = try snapshot([
    "harness": NSNull(), "mark": "", "name": "zsh", "interrupt": "ctrl-c", "sessionId": NSNull(),
    "state": "unsupported",
  ])

  #expect(chat.harness == nil)
  #expect(chat.interrupt == .ctrlC)
  #expect(chat.state == .unsupported)
  #expect(chat.model == nil)
  #expect(chat.canSendNow == nil)
}

@Test func decodesQueuedMessagesTheAgentCanTakeNow() throws {
  let chat = try snapshot([
    "harness": "codex", "mark": "openai", "name": "Codex", "interrupt": "ctrl-c",
    "queued": [["id": "queued-1", "text": "Also deploy", "images": 0]], "canSendNow": true,
  ])

  #expect(chat.waiting.map(\.text) == ["Also deploy"])
  #expect(chat.canSendNow == true)
  #expect(chat.withModel("gpt-5").canSendNow == true)
}

@Test func buildsChatStreamPathWithOptionalQueryParams() {
  #expect(
    TerminalChatSource.rex(session: "session:1", block: "block:a").chatPath()
      == "/api/rex/blocks/session%3A1/block%3Aa/chat/events")
  #expect(
    TerminalChatSource.rex(session: "s/1", block: "b/2").chatPath(sessionId: "abc-123", limit: 120)
      == "/api/rex/blocks/s%2F1/b%2F2/chat/events?sessionId=abc-123&limit=120")
  #expect(
    TerminalChatSource.rex(session: "s", block: "b").chatPath(sessionId: "", limit: 60)
      == "/api/rex/blocks/s/b/chat/events?limit=60")
  #expect(
    TerminalChatSource.rex(session: "s", block: "b").chatPath(agentId: "agent-1", limit: 60)
      == "/api/rex/blocks/s/b/chat/events?agentId=agent-1&limit=60")
  #expect(TerminalChatSource.shell("shell/1").chatPath() == "/api/terminals/shell%2F1/chat/events")
  #expect(
    TerminalChatSource.shell("home").chatPath(sessionId: "abc-123", limit: 150)
      == "/api/terminals/home/chat/events?sessionId=abc-123&limit=150")
}

@Test func groupsTheModelsByProviderWhereTheirIdsNameOne() throws {
  let plain = try snapshot(["availableModels": [["id": "opus", "label": "Opus 5"], ["id": "sonnet", "label": ""]]])
  let named = try snapshot([
    "harness": "opencode",
    "availableModels": [
      ["id": "openai/gpt-6", "label": "GPT-6"], ["id": "anthropic/claude-opus-5", "label": "Opus 5"],
      ["id": "openai/gpt-6-mini", "label": "GPT-6 mini"],
    ],
  ])

  #expect(plain.modelGroups.map(\.title) == ["Claude Code"])
  #expect(plain.modelGroups[0].models.map(\.title) == ["Opus 5", "sonnet"])
  #expect(plain.modelGroups[0].models.map(\.detail) == ["opus", nil])
  #expect(named.modelGroups.map(\.title) == ["OpenAI", "Anthropic"])
  #expect(named.modelGroups[0].models.map(\.id) == ["openai/gpt-6", "openai/gpt-6-mini"])
  #expect(try snapshot().modelGroups.isEmpty)
  #expect(named.modelGroups(matching: " mini ").flatMap(\.models).map(\.id) == ["openai/gpt-6-mini"])
  #expect(named.modelGroups(matching: "opus").map(\.title) == ["Anthropic"])
  #expect(named.modelGroups(matching: "nothing").isEmpty)
}

@Test func decodesTheSessionsSubagentsAndWhichOneIsShown() throws {
  let chat = try snapshot([
    "agentId": "agent-1",
    "agents": [
      ["id": "agent-1", "name": "Explore", "description": "Find the routes", "state": "running"],
      ["id": "agent-2", "name": "Reviewer", "state": "stopped"],
      ["id": "agent-3", "name": "Planner", "state": "sleeping"],
    ],
  ])

  #expect(chat.agentId == "agent-1")
  #expect(chat.subagents.map(\.name) == ["Explore", "Reviewer", "Planner"])
  #expect(chat.subagents.map(\.state) == [.running, .stopped, .done])
  #expect(chat.subagents[1].description == nil)
  #expect(chat.withModel("opus").subagents == chat.subagents)
}

@Test func showsTheAgentsChipForWorkflowsAloneAndWhatAnApprovalAsks() throws {
  let chat = try snapshot([
    "workflows": [
      [
        "id": "wf_1", "name": "review-changes", "state": "running", "progress": "Running · 1 of 2 finished",
        "agents": [
          ["id": "a1", "name": "Find bugs", "description": "Review", "state": "done"],
          ["id": "a2", "name": "Check tests", "state": "running"],
        ],
      ]
    ],
    "approval": ["title": "Bash command needs approval", "detail": "touch a1"],
  ])

  #expect(chat.hasAgents)
  #expect(chat.runs[0].agents.map(\.name) == ["Find bugs", "Check tests"])
  #expect(chat.approval?.detail == "touch a1")
  #expect(chat.withModel("opus").runs == chat.runs)
  #expect(chat.withModel("opus").approval == chat.approval)
  #expect(try !snapshot().hasAgents)
}

@Test func decodesChatEventsFromSSEStream() {
  var parser = ServerSentEventParser()
  let payload =
    #"{"harness":"codex","mark":"openai","name":"Codex","interrupt":"ctrl-c","status":"blocked","#
    + #""sessionId":"s1","messages":[],"tools":[],"hasEarlier":false,"candidates":[],"state":"ambiguous","revision":2}"#
  let wire =
    "event: ping\ndata: {}\n\n"
    + "event: chat_snapshot\ndata: \(payload)\n\n"
    + "event: other_event\ndata: \(payload)\n\n"
    + "event: chat_snapshot\ndata: {bad json}\n\n"

  let snapshots = parser.feed(Array(wire.utf8)).compactMap(TerminalChatSnapshot.init)

  #expect(snapshots.count == 1)
  #expect(snapshots[0].harness == "codex")
  #expect(snapshots[0].interrupt == .ctrlC)
  #expect(snapshots[0].status == .blocked)
  #expect(snapshots[0].state == .ambiguous)
}

@Test func readsTheContextShareAndTheModelsShortName() throws {
  let chat = try snapshot([
    "model": "claude-sonnet-4-6",
    "context": ["tokens": 50000, "window": 200000, "estimated": false],
    "availableModels": [
      ["id": "claude-sonnet-4-6", "label": "Sonnet 4.6"], ["id": "claude-opus-4-6", "label": "Opus 4.6"],
    ],
  ])

  #expect(chat.context?.percent == 25)
  #expect(chat.shortModelName == "Sonnet 4.6")
  #expect(chat.withModel("claude-opus-4-6").shortModelName == "Opus 4.6")
  #expect(chat.withModel("Opus 4.6").shortModelName == "Opus 4.6")
}

@Test func switchesModelsDirectlyOnlyWhereTheHarnessCan() {
  #expect(TerminalChatSnapshot.supportsDirectModelSwitch(harness: "claude"))
  #expect(!TerminalChatSnapshot.supportsDirectModelSwitch(harness: "opencode"))
  #expect(TerminalChatSnapshot.modelSwitchCommand(" gemini-4-neon-xhigh ") == "/model gemini-4-neon-xhigh")
}

private struct TerminalChatQuestionFixtures: Decodable {
  struct Answer: Decodable {
    let selectedIndices: [Int]
    let customText: String?
  }

  struct Step: Decodable {
    let kind: String
    let key: TerminalChatKey?
    let text: String?

    var keyStep: TerminalChatKeyStep? {
      kind == "paste" ? text.map { .paste($0) } : key.map { .key($0) }
    }
  }

  struct Case: Decodable {
    let name: String
    let question: TerminalChatQuestion
    let answers: [Answer]
    let steps: [Step]
  }

  let cases: [Case]
}

private struct TerminalChatCommandFixtures: Decodable {
  struct Case: Decodable {
    let harness: String
    let modelId: String
    let sessionId: String
    let modelPicker: String
    let modelSwitch: String?
    let resumePicker: String
    let resume: String?
  }

  let cases: [Case]
}

@Test func composesHarnessCommandsMatchingSharedFixtures() throws {
  let fixtures: TerminalChatCommandFixtures = try sharedFixture(
    "packages/shared/src/terminal/terminal-chat-commands.fixtures.json")

  try #require(!fixtures.cases.isEmpty)

  for item in fixtures.cases {
    #expect(TerminalChatSnapshot.modelPickerCommand(harness: item.harness) == item.modelPicker, "\(item.harness)")
    #expect(
      TerminalChatSnapshot.modelSwitchCommand(item.modelId, harness: item.harness) == item.modelSwitch,
      "\(item.harness) \(item.modelId)")
    #expect(TerminalChatSnapshot.resumePickerCommand(harness: item.harness) == item.resumePicker, "\(item.harness)")
    #expect(
      TerminalChatSnapshot.resumeSessionCommand(harness: item.harness, sessionId: item.sessionId) == item.resume,
      "\(item.harness) \(item.sessionId)")
  }
}

@Test func encodesQuestionAnswersMatchingSharedFixtures() throws {
  let fixtures: TerminalChatQuestionFixtures = try sharedFixture(
    "packages/shared/src/terminal/terminal-chat-questions.fixtures.json")

  try #require(!fixtures.cases.isEmpty)

  for item in fixtures.cases {
    let answers = item.answers.map {
      TerminalChatQuestionAnswer(selectedIndices: $0.selectedIndices, customText: $0.customText)
    }
    let expected = item.steps.compactMap(\.keyStep)

    try #require(expected.count == item.steps.count, "\(item.name)")

    #expect(item.question.encodeAnswers(answers) == expected, "\(item.name)")
  }
}
