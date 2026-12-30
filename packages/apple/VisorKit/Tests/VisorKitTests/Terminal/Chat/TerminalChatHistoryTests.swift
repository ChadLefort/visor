import Foundation
import Testing

@testable import VisorKit

private struct ChatWindow: Decodable, Sendable {
  let sessionId: String?
  var agentId: String?
  let ids: [String]
}

private struct JoinCase: Decodable, Sendable {
  let name: String
  let shown: ChatWindow
  let next: ChatWindow
  let max: Int
  let expected: [String]
}

private struct EarlierCase: Decodable, Sendable {
  let name: String
  let limit: Int
  let shown: Int
  let step: Int
  let max: Int
  let next: Int?
}

private struct ChatHistoryCases: Decodable, Sendable {
  let join: [JoinCase]
  let earlier: [EarlierCase]
}

private func cases() throws -> ChatHistoryCases {
  try sharedFixture("apps/app/src/web/terminal/chat-history.fixtures.json")
}

private func limits(first: Int = 60, step: Int = 60, max: Int) -> TerminalChatLimits {
  TerminalChatLimits(default: first, step: step, min: 1, streamMin: 1, max: max, loadAheadScreens: 3)
}

private func snapshot(_ window: ChatWindow, hasEarlier: Bool = false) throws -> TerminalChatSnapshot {
  let messages = window.ids.map { #"{"id":"\#($0)","role":"assistant","text":"\#($0)"}"# }.joined(separator: ",")
  let session = window.sessionId.map { #""sessionId":"\#($0)","# } ?? ""
  let agent = window.agentId.map { #""agentId":"\#($0)","# } ?? ""
  let json = #"""
    {"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape",\#(session)\#(agent)
    "messages":[\#(messages)],"agents":[],"queued":[],"tools":[],
    "hasEarlier":\#(hasEarlier),"candidates":[],"state":"ready","revision":1}
    """#

  return try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))
}

@Test(arguments: try cases().join)
private func joinsWindowsAsTheWebDoes(_ test: JoinCase) throws {
  var history = TerminalChatHistory(limits: limits(max: test.max))

  history.receive(try snapshot(test.shown))
  history.receive(try snapshot(test.next))

  #expect(history.messages.map(\.id) == test.expected, "\(test.name)")
}

@Test(arguments: try cases().earlier)
private func asksForEarlierPagesAsTheWebDoes(_ test: EarlierCase) throws {
  var history = TerminalChatHistory(limits: limits(first: test.limit, step: test.step, max: test.max))

  history.receive(try snapshot(ChatWindow(sessionId: "s1", ids: (0..<test.shown).map { "m\($0)" }), hasEarlier: true))

  #expect(history.askEarlier() == (test.next != nil), "\(test.name)")
  #expect(history.limit == test.next ?? test.limit, "\(test.name)")
}

@Test func saysWhenAPageOfEarlierMessagesLandsBeforeThoseShown() throws {
  var history = TerminalChatHistory(limits: limits(max: 1000))

  history.receive(try snapshot(ChatWindow(sessionId: "s1", ids: ["c", "d"]), hasEarlier: true))
  history.receive(try snapshot(ChatWindow(sessionId: "s1", ids: ["a", "b", "c", "d"])))

  #expect(history.addedEarlier)
}

@Test(arguments: [
  ChatWindow(sessionId: "s1", ids: ["c", "d", "e"]),
  ChatWindow(sessionId: "s1", ids: ["x", "y"]),
  ChatWindow(sessionId: "s2", ids: ["a", "b", "c", "d"]),
])
private func addsNothingEarlierWhenTheWindowMovesOnOrStartsOver(_ next: ChatWindow) throws {
  var history = TerminalChatHistory(limits: limits(max: 1000))

  history.receive(try snapshot(ChatWindow(sessionId: "s1", ids: ["c", "d"]), hasEarlier: true))
  history.receive(try snapshot(next))

  #expect(!history.addedEarlier)
}
