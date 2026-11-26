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
