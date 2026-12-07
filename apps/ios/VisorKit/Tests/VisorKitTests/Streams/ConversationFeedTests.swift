import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private struct Whole: Decodable {
  let value: [String: JSONValue]
}

private func demoSnapshot() throws -> String {
  let line = String(decoding: try fixture("conversation.sse"), as: UTF8.self)
    .components(separatedBy: "\n").first { $0.hasPrefix("data: ") }

  return String(try #require(line).dropFirst(6))
}

@Test func patchesReadAsTheWholeValueTheyMake() throws {
  let snapshot = try demoSnapshot()
  var raw = try JSONDecoder().decode(Whole.self, from: Data(snapshot.utf8)).value
  var feed = ConversationFeed()

  #expect(feed.receive(.init(event: "snapshot", data: snapshot)) == .updated)
  #expect(feed.snapshot == (try JSONValue.object(raw).decode(ConversationSnapshot.self)))

  let count = try #require(raw["messages"]?.array).count
  let picture = try noisyPicture(width: 90, height: 160)
  let call = #"{"id":"call","role":"tool","text":"","toolName":"browser","toolCallId":"shot","toolPhase":"call"}"#
  let shot = #"""
    {"id":"shot","role":"tool","text":"Screenshot","toolName":"browser","toolCallId":"shot","toolPhase":"result",\#
    "images":[{"mimeType":"image/png","data":"\#(picture)"}]}
    """#
  let tool = #"{"id":"next","name":"bash","arguments":"{}","output":"a"}"#
  let steps: [(String, ConversationFeed.Change)] = [
    (#"{"revision":1,"set":{"partial":"Hel"}}"#, .head),
    (#"{"revision":2,"text":[["partial",3,"lo"]]}"#, .partial),
    (
      #"{"revision":3,"append":{"from":\#(count),"items":[\#(call),\#(shot)]},"set":{"partial":""}}"#,
      .messages
    ),
    (#"{"revision":4,"set":{"tools":[\#(tool)]}}"#, .head),
    (#"{"revision":5,"drop":2,"set":{"partialThinking":"Hmm"}}"#, .messages),
    (#"{"revision":6,"text":[["partialThinking",3,", yes"]]}"#, .head),
    (
      #"{"revision":7,"append":{"from":\#(count - 1),"items":[\#(shot)]},"unset":["partialThinking"]}"#,
      .messages
    ),
  ]

  for (step, change) in steps {
    raw = try #require(
      applyPatch(raw, JSONDecoder().decode(SnapshotPatch<JSONValue>.self, from: Data(step.utf8)), split: "messages"))

    #expect(feed.receive(.init(event: "patch", data: step)) == .updated, "\(step)")
    #expect(feed.change == change, "\(step)")
    #expect(feed.snapshot == (try JSONValue.object(raw).decode(ConversationSnapshot.self)), "\(step)")
  }

  #expect(feed.snapshot?.messages.last?.images?.first?.pixelSize == CGSize(width: 90, height: 160))
}

@Test func startsAgainRatherThanSayingASnapshotOutOfTurnIsUnreadable() throws {
  var feed = ConversationFeed()
  let unreadable = #"{"revision":1,"value":{"messages":[{"id":"x"}]}}"#

  #expect(feed.receive(.init(event: "snapshot", data: unreadable)) == .restart)
  #expect(feed.receive(.init(event: "snapshot", data: "{")) == .restart)

  guard
    case .unreadable(let summary) = feed.receive(.init(event: "snapshot", data: unreadable.replacing("1", with: "0")))
  else {
    Issue.record("A snapshot without an agent read as something else")

    return
  }

  #expect(summary == "missing key agent")
}
