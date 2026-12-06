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

@Test func readsWhatWaitsForTheAgent() throws {
  let snapshot = try JSONDecoder().decode(
    TerminalChatSnapshot.self,
    from: Data(
      """
      {"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape","sessionId":"s1",
       "messages":[],"queued":[{"id":"queued-1","text":"Deploy too","images":0},{"id":"queued-2","text":"","images":2}],
       "tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":1}
      """.utf8))

  #expect(snapshot.waiting.map(\.shownText) == ["Deploy too", "2 images"])
}

@Test func exposesContractDefaults() {
  #expect(TerminalChatSnapshot.compactCommand == "/compact")
  #expect(TerminalChatSnapshot.supportedHarnessNames.contains("Claude Code"))
  #expect(TerminalChatSnapshot.supportedHarnessNames.contains("OpenCode"))
  #expect(TerminalChatLimits.server.default > 0)
  #expect(TerminalChatLimits.server.step > 0)
  #expect(TerminalChatLimits.server.max >= TerminalChatLimits.server.default)
}

@Test func decodesTerminalChatSnapshotAndCandidates() throws {
  let json = """
    {
      "harness": "claude",
      "mark": "claude-code",
      "name": "Claude Code",
      "interrupt": "escape",
      "status": "working",
      "sessionId": "session-abc",
      "model": "claude-sonnet-4-6",
      "thinking": "Reading the diff",
      "messages": [
        {"id": "m1", "role": "user", "text": "Fix the bug"},
        {"id": "m2", "role": "assistant", "text": "Looking into it."}
      ],
      "tools": [
        {"id": "t1", "name": "read", "arguments": "{\\"path\\":\\"README.md\\"}", "output": "ok"}
      ],
      "hasEarlier": true,
      "candidates": [
        {"id": "session-abc", "title": "  Fix bug  ", "label": "Fix bug", "updatedAt": "2026-11-26T08:00:00.000Z"},
        {"id": "session-1234567890-extra", "label": "session-1234", "updatedAt": "2026-11-25T08:00:00.000Z"}
      ],
      "state": "ready",
      "revision": 4
    }
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))

  #expect(snapshot.harness == "claude")
  #expect(snapshot.mark == "claude-code")
  #expect(snapshot.name == "Claude Code")
  #expect(snapshot.interrupt == .escape)
  #expect(snapshot.status == .working)
  #expect(snapshot.sessionId == "session-abc")
  #expect(snapshot.model == "claude-sonnet-4-6")
  #expect(snapshot.messages.count == 2)
  #expect(snapshot.tools.count == 1)
  #expect(snapshot.hasEarlier)
  #expect(snapshot.candidates.count == 2)
  #expect(snapshot.candidates[0].title == "  Fix bug  ")
  #expect(snapshot.candidates[1].title == nil)
  #expect(snapshot.sessionChipLabel(selectedSessionId: nil) == "Fix bug")
  #expect(snapshot.sessionChipLabel(selectedSessionId: "session-1234567890-extra") == "session-1234")
  #expect(snapshot.sessionChipLabel(selectedSessionId: "unknown-session") == "Resume")
  #expect(ISO8601.date(snapshot.candidates[0].updatedAt) != nil)
  #expect(snapshot.state == .ready)
  #expect(snapshot.revision == 4)
}

@Test func resolvesProviderMarkIdFromUsageModelPrefixMarkOrHarness() throws {
  let decode = { (body: String) throws -> TerminalChatSnapshot in
    try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(body.utf8))
  }

  let base = """
    "name":"OpenCode","interrupt":"escape","status":"idle","sessionId":"s1",
    "messages":[],"tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":1
    """

  let fromUsage = try decode(
    """
    {"harness":"opencode","mark":"opencode","model":"openai/gpt-5.4",
     "providerUsage":{"state":"ready","providerId":"anthropic"},\(base)}
    """)
  let fromModelPrefix = try decode(
    """
    {"harness":"opencode","mark":"opencode","model":"openai/gpt-5.4",\(base)}
    """)
  let fromMark = try decode(
    """
    {"harness":"claude","mark":"claude-code","model":"claude-sonnet-4-6",\(base)}
    """)
  let fromHarness = try decode(
    """
    {"harness":"pi","mark":"","model":"sonnet",\(base)}
    """)

  #expect(fromUsage.providerMarkId == "anthropic")
  #expect(fromModelPrefix.providerMarkId == "openai")
  #expect(fromMark.providerMarkId == "claude-code")
  #expect(fromHarness.providerMarkId == "pi")
}

@Test func decodesUnsupportedAndCtrlCSnapshots() throws {
  let json = """
    {
      "harness": null,
      "mark": "",
      "name": "zsh",
      "interrupt": "ctrl-c",
      "status": "idle",
      "sessionId": null,
      "messages": [],
      "tools": [],
      "hasEarlier": false,
      "candidates": [],
      "state": "unsupported",
      "revision": 1
    }
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))

  #expect(snapshot.harness == nil)
  #expect(snapshot.interrupt == .ctrlC)
  #expect(snapshot.state == .unsupported)
  #expect(snapshot.model == nil)
  #expect(snapshot.canSendNow == nil)
}

@Test func decodesQueuedMessagesTheAgentCanTakeNow() throws {
  let json = """
    {"harness":"codex","mark":"openai","name":"Codex","interrupt":"ctrl-c","sessionId":"s1",
     "messages":[],"queued":[{"id":"queued-1","text":"Also deploy","images":0}],"canSendNow":true,
     "tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":2}
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))

  #expect(snapshot.waiting.map(\.text) == ["Also deploy"])
  #expect(snapshot.canSendNow == true)
  #expect(snapshot.withModel("gpt-5").canSendNow == true)
}

@Test func decodesRexPaneChatHarnessAndRemainsBackwardCompatible() throws {
  let json = """
    {"available":true,"keys":{},"popups":[],
     "sessions":[{"id":"session:1","label":"work","active":"window:1","windows":[
       {"id":"window:1","label":"code","focused":"block:a","panes":[
         {"id":"block:a","paneKey":"rex:session:1:block:a","label":"claude","program":"claude","chatHarness":"claude","status":"working","rect":[0,0,0.5,1],"floating":false},
         {"id":"block:b","paneKey":"rex:session:1:block:b","label":"shell","program":"zsh","chatHarness":null,"status":"idle","rect":[0.5,0,0.5,1],"floating":false},
         {"id":"block:c","paneKey":"rex:session:1:block:c","label":"legacy","program":"zsh","status":"idle","rect":[0,0,1,1],"floating":false}]}]}]}
    """
  let rex = try JSONDecoder().decode(RexSessions.self, from: Data(json.utf8))

  #expect(rex.locate("block:a")?.pane.chatHarness == "claude")
  #expect(rex.locate("block:b")?.pane.chatHarness == nil)
  #expect(rex.locate("block:c")?.pane.chatHarness == nil)
}

@Test func buildsChatStreamPathWithOptionalQueryParams() {
  #expect(
    RexConnection.chatPath(session: "session:1", block: "block:a")
      == "/api/rex/blocks/session%3A1/block%3Aa/chat/events")
  #expect(
    RexConnection.chatPath(session: "s/1", block: "b/2", sessionId: "abc-123", limit: 120)
      == "/api/rex/blocks/s%2F1/b%2F2/chat/events?sessionId=abc-123&limit=120")
  #expect(
    RexConnection.chatPath(session: "s", block: "b", sessionId: "", limit: 60)
      == "/api/rex/blocks/s/b/chat/events?limit=60")
  #expect(
    RexConnection.chatPath(session: "s", block: "b", agentId: "agent-1", limit: 60)
      == "/api/rex/blocks/s/b/chat/events?agentId=agent-1&limit=60")
}

@Test func decodesTheSessionsSubagentsAndWhichOneIsShown() throws {
  let json = """
    {"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape","status":"working",
     "sessionId":"session-abc","agentId":"agent-1",
     "agents":[
       {"id":"agent-1","name":"Explore","description":"Find the routes","state":"running"},
       {"id":"agent-2","name":"Reviewer","state":"stopped"}],
     "messages":[],"tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":1}
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))

  #expect(snapshot.agentId == "agent-1")
  #expect(snapshot.subagents.map(\.name) == ["Explore", "Reviewer"])
  #expect(snapshot.subagents.map(\.state) == [.running, .done])
  #expect(snapshot.subagents[1].description == nil)
  #expect(snapshot.withModel("opus").subagents == snapshot.subagents)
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

  let snapshots = parser.feed(Array(wire.utf8)).compactMap(RexConnection.chatSnapshot(from:))

  #expect(snapshots.count == 1)
  #expect(snapshots[0].harness == "codex")
  #expect(snapshots[0].interrupt == .ctrlC)
  #expect(snapshots[0].status == .blocked)
  #expect(snapshots[0].state == .ambiguous)
}

@Test func decodesAvailableModelsAndQuestionInSnapshot() throws {
  let json = """
    {
      "harness": "claude",
      "mark": "claude-code",
      "name": "Claude Code",
      "interrupt": "escape",
      "status": "blocked",
      "sessionId": "session-1",
      "model": "claude-sonnet-4-6",
      "context": {"tokens": 50000, "window": 200000, "estimated": false},
      "availableModels": [
        {"id": "claude-sonnet-4-6", "label": "Sonnet 4.6"},
        {"id": "claude-opus-4-6", "label": "Opus 4.6"}
      ],
      "question": {
        "id": "call-1",
        "submitMode": "tui-menu",
        "questions": [
          {
            "header": "Deploy",
            "question": "Which environment?",
            "multiSelect": false,
            "options": [
              {"label": "Staging", "description": "Deploy to staging first"},
              {"label": "Production"}
            ]
          }
        ]
      },
      "messages": [],
      "tools": [],
      "hasEarlier": false,
      "candidates": [],
      "state": "ready",
      "revision": 7
    }
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))

  #expect(snapshot.models.count == 2)
  #expect(snapshot.models[0] == TerminalChatModel(id: "claude-sonnet-4-6", label: "Sonnet 4.6"))
  #expect(snapshot.models[1] == TerminalChatModel(id: "claude-opus-4-6", label: "Opus 4.6"))
  #expect(snapshot.context?.tokens == 50000)
  #expect(snapshot.context?.window == 200000)
  #expect(snapshot.contextPercent == 25)
  #expect(snapshot.shortModelName == "Sonnet 4.6")
  #expect(snapshot.withModel("claude-opus-4-6").shortModelName == "Opus 4.6")
  #expect(snapshot.withModel("Opus 4.6").shortModelName == "Opus 4.6")
  #expect(snapshot.question?.id == "call-1")
  #expect(snapshot.question?.submitMode == .tuiMenu)
  #expect(snapshot.question?.questions.count == 1)
  #expect(snapshot.question?.questions[0].header == "Deploy")
  #expect(snapshot.question?.questions[0].question == "Which environment?")
  #expect(snapshot.question?.questions[0].multiSelect == false)
  #expect(snapshot.question?.questions[0].options.count == 2)
  #expect(snapshot.question?.questions[0].options[0].description == "Deploy to staging first")
  #expect(snapshot.question?.questions[0].options[1].description == nil)
}

@Test func formatsModelSwitchCommand() {
  #expect(TerminalChatSnapshot.modelPickerCommand(harness: "claude") == "/model")
  #expect(TerminalChatSnapshot.modelPickerCommand(harness: "opencode") == "/models")
  #expect(TerminalChatSnapshot.supportsDirectModelSwitch(harness: "claude"))
  #expect(!TerminalChatSnapshot.supportsDirectModelSwitch(harness: "opencode"))
  #expect(TerminalChatSnapshot.modelSwitchCommand(" gemini-4-neon-xhigh ") == "/model gemini-4-neon-xhigh")
  #expect(TerminalChatSnapshot.modelSwitchCommand("claude-opus-4-6", harness: "claude") == "/model claude-opus-4-6")
  #expect(TerminalChatSnapshot.modelSwitchCommand("openai/gpt-5.4", harness: "opencode") == nil)
  #expect(TerminalChatSnapshot.modelSwitchCommand("   ", harness: "pi") == nil)
}

@Test func formatsResumeSessionCommand() {
  #expect(TerminalChatSnapshot.resumePickerCommand(harness: "claude") == "/resume")
  #expect(TerminalChatSnapshot.resumePickerCommand(harness: "opencode") == "/resume")
  #expect(
    TerminalChatSnapshot.resumeSessionCommand(harness: "claude", sessionId: " sess-123 ") == "/resume sess-123")
  #expect(TerminalChatSnapshot.resumeSessionCommand(harness: "pi", sessionId: "sess-123") == nil)
  #expect(TerminalChatSnapshot.resumeSessionCommand(harness: "claude", sessionId: "   ") == nil)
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
