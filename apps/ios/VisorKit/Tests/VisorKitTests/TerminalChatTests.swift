import Foundation
import Testing

@testable import VisorKit

@Test func encodesInterruptBytesForEachHarness() {
  #expect(TerminalChatInterrupt.escape.bytes == [0x1B])
  #expect(TerminalChatInterrupt.ctrlC.bytes == [0x03])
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
        {"id": "session-abc", "title": "Fix bug", "updatedAt": "2026-11-26T08:00:00.000Z", "active": true},
        {"id": "session-old", "updatedAt": "2026-11-25T08:00:00.000Z", "active": false}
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
  #expect(snapshot.thinking == "Reading the diff")
  #expect(snapshot.messages.count == 2)
  #expect(snapshot.tools.count == 1)
  #expect(snapshot.hasEarlier)
  #expect(snapshot.candidates.count == 2)
  #expect(snapshot.candidates[0].title == "Fix bug")
  #expect(snapshot.candidates[0].active)
  #expect(snapshot.candidates[1].title == nil)
  #expect(!snapshot.candidates[1].active)
  #expect(snapshot.state == .ready)
  #expect(snapshot.revision == 4)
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
  #expect(snapshot.thinking == nil)
}

@Test func decodesRexPaneChatHarnessAndRemainsBackwardCompatible() throws {
  let json = """
    {"available":true,"keys":{},"popups":[],
     "sessions":[{"id":"session:1","label":"work","active":"window:1","windows":[
       {"id":"window:1","label":"code","focused":"block:a","panes":[
         {"id":"block:a","label":"claude","program":"claude","chatHarness":"claude","status":"working","rect":[0,0,0.5,1],"floating":false},
         {"id":"block:b","label":"shell","program":"zsh","chatHarness":null,"status":"idle","rect":[0.5,0,0.5,1],"floating":false},
         {"id":"block:c","label":"legacy","program":"zsh","status":"idle","rect":[0,0,1,1],"floating":false}]}]}]}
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
}

@Test func decodesChatEventsFromSSEStream() {
  var parser = ServerSentEventParser()
  let payload =
    #"{"harness":"codex","mark":"openai","name":"Codex","interrupt":"ctrl-c","status":"blocked","#
    + #""sessionId":"s1","messages":[],"tools":[],"hasEarlier":false,"candidates":[],"state":"ambiguous","revision":2}"#
  let wire =
    "event: ping\ndata: {}\n\n"
    + "event: chat_snapshot\ndata: \(payload)\n\n"
    + "event: chat_delta\ndata: \(payload)\n\n"
    + "event: chat_snapshot\ndata: {bad json}\n\n"

  let snapshots = parser.feed(Array(wire.utf8)).compactMap(RexConnection.chatSnapshot(from:))

  #expect(snapshots.count == 2)
  #expect(snapshots[0].harness == "codex")
  #expect(snapshots[0].interrupt == .ctrlC)
  #expect(snapshots[0].status == .blocked)
  #expect(snapshots[0].state == .ambiguous)
  #expect(snapshots[1] == snapshots[0])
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
  #expect(TerminalChatSnapshot.modelSwitchCommand(" gemini-4-neon-xhigh ") == "/model gemini-4-neon-xhigh")
  #expect(TerminalChatSnapshot.modelSwitchCommand("claude-opus-4-6") == "/model claude-opus-4-6")
}

@Test func formatsResumeSessionCommand() {
  #expect(TerminalChatSnapshot.resumePickerCommand == "/resume")
  #expect(
    TerminalChatSnapshot.resumeSessionCommand(harness: "claude", sessionId: " sess-123 ") == "/resume sess-123")
  #expect(TerminalChatSnapshot.resumeSessionCommand(harness: "pi", sessionId: "sess-123") == nil)
  #expect(TerminalChatSnapshot.resumeSessionCommand(harness: "claude", sessionId: "   ") == nil)
}

@Test func encodesQuestionAnswersForSingleSelectCustomMultiSelectMultiQuestionAndPrompt() {
  let down = TerminalChatKeyStep.raw("\u{1B}[B")
  let enter = TerminalChatKeyStep.raw("\r")
  let space = TerminalChatKeyStep.raw(" ")

  let single = TerminalChatQuestion(
    id: "q1",
    submitMode: .tuiMenu,
    questions: [
      TerminalChatQuestionItem(
        question: "Pick one", header: nil, multiSelect: nil,
        options: [
          TerminalChatQuestionOption(label: "A", description: nil),
          TerminalChatQuestionOption(label: "B", description: nil),
        ])
    ])

  #expect(single.encodeAnswers([TerminalChatQuestionAnswer(selectedIndices: [1])]) == [down, enter])
  #expect(
    single.encodeAnswers([TerminalChatQuestionAnswer(selectedIndices: [], customText: "Custom choice")])
      == [down, down, .paste("Custom choice"), enter])

  let multi = TerminalChatQuestion(
    id: "q2",
    submitMode: .tuiMenu,
    questions: [
      TerminalChatQuestionItem(
        question: "Pick many", header: nil, multiSelect: true,
        options: [
          TerminalChatQuestionOption(label: "A", description: nil),
          TerminalChatQuestionOption(label: "B", description: nil),
          TerminalChatQuestionOption(label: "C", description: nil),
        ])
    ])

  #expect(
    multi.encodeAnswers([TerminalChatQuestionAnswer(selectedIndices: [2, 0])])
      == [space, down, down, space, down, down, enter])
  #expect(
    multi.encodeAnswers([TerminalChatQuestionAnswer(selectedIndices: [1], customText: "Extra")])
      == [down, space, down, down, .paste("Extra"), enter])

  let multiQuestion = TerminalChatQuestion(
    id: "q3",
    submitMode: .tuiMenu,
    questions: [
      TerminalChatQuestionItem(
        question: "First", header: nil, multiSelect: false,
        options: [
          TerminalChatQuestionOption(label: "One", description: nil),
          TerminalChatQuestionOption(label: "Two", description: nil),
        ]),
      TerminalChatQuestionItem(
        question: "Second", header: nil, multiSelect: false,
        options: [
          TerminalChatQuestionOption(label: "Yes", description: nil),
          TerminalChatQuestionOption(label: "No", description: nil),
        ]),
    ])

  #expect(
    multiQuestion.encodeAnswers([
      TerminalChatQuestionAnswer(selectedIndices: [1]),
      TerminalChatQuestionAnswer(selectedIndices: [0]),
    ]) == [down, enter, enter, enter])

  let prompt = TerminalChatQuestion(
    id: "q4",
    submitMode: .prompt,
    questions: [
      TerminalChatQuestionItem(
        question: "Pick one", header: nil, multiSelect: nil,
        options: [
          TerminalChatQuestionOption(label: "Ship it", description: nil),
          TerminalChatQuestionOption(label: "Wait", description: nil),
        ]),
      TerminalChatQuestionItem(
        question: "Notes", header: nil, multiSelect: true,
        options: [
          TerminalChatQuestionOption(label: "Fast", description: nil)
        ]),
    ])

  #expect(
    prompt.encodeAnswers([
      TerminalChatQuestionAnswer(selectedIndices: [0]),
      TerminalChatQuestionAnswer(selectedIndices: [0], customText: "Now"),
    ]) == [.paste("Ship it\nFast, Now"), enter])
  #expect(prompt.encodeAnswers([]) == [])
}
