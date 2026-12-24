import SwiftUI
import Testing
import VisorKit

@testable import Visor

private let messages = Data(
  #"""
  [{"id":"asked","role":"user","text":"Is it clean?"},
   {"id":"ran","role":"user","text":"git status","shell":{"requestId":"ran","shared":true,"command":"git status",
    "output":"clean","truncated":false,"status":"done","exitCode":null,"durationMs":0}},
   {"id":"running","role":"user","text":"bun test","shell":{"requestId":"running","shared":true,"command":"bun test",
    "output":"","truncated":false,"status":"running","exitCode":null,"durationMs":null}},
   {"id":"thinking","role":"assistant","text":"","thinking":"Looking at it"},
   {"id":"answered","role":"assistant","text":"It is."},
   {"id":"note","role":"system","text":"Compacted"},
   {"id":"call","role":"tool","text":"","toolName":"bash","toolCallId":"1","toolPhase":"call",
    "toolArguments":"{\"command\":\"ls\"}"},
   {"id":"result","role":"tool","text":"README.md","toolName":"bash","toolCallId":"1","toolPhase":"result"},
   {"id":"page","role":"tool","text":"ok","artifacts":[
    {"id":"a","title":"Board","url":"https://claude.ai/artifact/a"}]}]
  """#.utf8)

@MainActor
@Test func aTerminalChatDrawsEveryKindOfRow() throws {
  let client = VisorClient(
    server: Server(origin: try #require(URL(string: "http://fixture.invalid"))), cookie: nil,
    configuration: .ephemeral)
  let app = AppModel(showing: client)
  defer {
    app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
    app.group.forget()
  }

  let items = Timeline.items(try JSONDecoder().decode([Message].self, from: messages), tools: [])

  #expect(items.count == 8)

  for item in items {
    let row = TerminalChatRow(
      item: item, assistantName: "Claude Code", mark: "claude-code", artifacts: item.claudeArtifacts(latest: [:]),
      onAsk: { _ in }
    )
    .keepsTranscriptRows()
    .environment(app)
    let size = UIHostingController(rootView: row).sizeThatFits(in: CGSize(width: 390, height: 2000))

    #expect(size.height > 10, "\(item.id) draws nothing")
  }
}
