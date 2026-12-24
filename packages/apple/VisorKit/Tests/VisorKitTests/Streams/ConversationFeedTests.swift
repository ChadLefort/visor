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
  let shell =
    #"{"requestId":"run","shared":true,"command":"ls","output":"a","truncated":false,"status":"running","exitCode":null,"durationMs":1}"#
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
    (
      #"{"revision":8,"set":{"permission":{"id":"q","title":"Run ls","options":[{"id":"allow","label":"Allow"}]}}}"#,
      .head
    ),
    (#"{"revision":9,"grow":[[["tools",0,"output"],1,0,"b🛹"]]}"#, .output),
    (#"{"revision":10,"grow":[[["tools",0,"output"],4,2,"c"]]}"#, .output),
    (#"{"revision":11,"grow":[[["tools",0,"arguments"],2,0," "]]}"#, .head),
    (#"{"revision":12,"set":{"shells":{"7":\#(shell)}}}"#, .head),
    (#"{"revision":13,"grow":[[["shells","7","output"],1,0,"b"]]}"#, .output),
  ]

  for (step, change) in steps {
    raw = try #require(
      applyPatch(raw, JSONDecoder().decode(SnapshotPatch<JSONValue>.self, from: Data(step.utf8)), split: "messages"))

    #expect(feed.receive(.init(event: "patch", data: step)) == .updated, "\(step)")
    #expect(feed.change == change, "\(step)")
    #expect(feed.snapshot == (try JSONValue.object(raw).decode(ConversationSnapshot.self)), "\(step)")
  }

  #expect(feed.snapshot?.messages.last?.images?.first?.pixelSize == CGSize(width: 90, height: 160))
  #expect(feed.snapshot?.permission?.options.map(\.id) == ["allow"])
  #expect(feed.snapshot?.tools.map(\.output) == ["🛹c"])
  #expect(feed.snapshot?.shells?["7"]?.output == "ab")
  #expect(feed.receive(.init(event: "patch", data: #"{"revision":15,"set":{}}"#)) == .restart)
}

@Test func rebuildsTheDemoConversation() throws {
  var parser = ServerSentEventParser()
  var feed = ConversationFeed()

  for event in parser.feed(try fixture("conversation.sse")) {
    #expect(feed.receive(event) == .updated)
  }

  let snapshot = try #require(feed.snapshot)

  #expect(snapshot.ticket.key == "TEST-428")
  #expect(snapshot.messages.contains { $0.role == .tool })
  #expect(snapshot.agent.model.id.isEmpty == false)
  #expect(snapshot.usage?.costLabel == "$0.00")
}

@Test func picturesSentByReferenceReadThroughSnapshotsAppendsAndDrops() throws {
  let snapshot = try demoSnapshot()
  let raw = try JSONDecoder().decode(Whole.self, from: Data(snapshot.utf8)).value
  let count = try #require(raw["messages"]?.array).count
  var feed = ConversationFeed()

  func shot(_ id: String, _ index: Int) -> String {
    #"""
    {"id":"\#(id)","role":"tool","text":"Screenshot","toolName":"browser","toolCallId":"\#(id)","toolPhase":"result",\#
    "images":[{"mimeType":"image/png","url":"/api/tickets/TEST-1/images/\#(id)/\#(index)","width":1179,"height":2556}]}
    """#
  }

  #expect(feed.receive(.init(event: "snapshot", data: snapshot)) == .updated)
  #expect(
    feed.receive(.init(event: "patch", data: #"{"revision":1,"append":{"from":\#(count),"items":[\#(shot("a", 0))]}}"#))
      == .updated)

  let appended = try #require(feed.snapshot?.messages.last?.images?.first)

  #expect(appended.url == "/api/tickets/TEST-1/images/a/0")
  #expect(appended.data == nil)
  #expect(appended.pixelSize == CGSize(width: 1179, height: 2556))

  #expect(
    feed.receive(
      .init(event: "patch", data: #"{"revision":2,"drop":1,"append":{"from":\#(count),"items":[\#(shot("b", 1))]}}"#))
      == .updated)
  #expect(feed.snapshot?.messages.count == count + 1)
  #expect(feed.snapshot?.messages.last?.images?.first?.url == "/api/tickets/TEST-1/images/b/1")
  #expect(feed.snapshot?.messages.last?.images?.first != appended)
}

@Test func picturesReadInlineOrByReference() throws {
  let picture = try noisyPicture(width: 90, height: 160)
  let images = try JSONDecoder().decode(
    [ImageAttachment].self,
    from: Data(
      #"""
      [{"mimeType":"image/png","data":"\#(picture)"},
      {"mimeType":"image/jpeg","url":"/api/tickets/TEST-1/images/m/0","width":640,"height":480},
      {"mimeType":"image/jpeg","url":"/api/tickets/TEST-1/images/m/1"}]
      """#.utf8))

  #expect(images[0].url == nil)
  #expect(images[0].bytes != nil)
  #expect(images[0].pixelSize == CGSize(width: 90, height: 160))
  #expect(images[1].bytes == nil)
  #expect(images[1].pixelSize == CGSize(width: 640, height: 480))
  #expect(images[2].pixelSize == nil)
  #expect(throws: DecodingError.self) {
    try JSONDecoder().decode(ImageAttachment.self, from: Data(#"{"mimeType":"image/png"}"#.utf8))
  }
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

@Test func saysWhereAConversationItCantReadWentWrongRatherThanStartingAgain() throws {
  let snapshot = try demoSnapshot()
  let raw = try JSONDecoder().decode(Whole.self, from: Data(snapshot.utf8)).value
  let count = try #require(raw["messages"]?.array).count
  var feed = ConversationFeed()

  #expect(feed.receive(.init(event: "snapshot", data: snapshot)) == .updated)

  let appended = #"{"revision":1,"append":{"from":\#(count),"items":[{"id":"x","text":"Hello"}]}}"#

  guard case .unreadable(let summary) = feed.receive(.init(event: "patch", data: appended)) else {
    Issue.record("A message without a role read as something else")

    return
  }

  #expect(summary.contains("role"))
}

extension StubbedNetworkTests {
  @Test func conversationStreamAsksForPicturesByReferenceAndOutputOnce() async throws {
    let (heard, hearing) = AsyncStream<[String?]>.makeStream()

    StubProtocol.handler = { request in
      hearing.yield(["X-Visor-Images", "X-Visor-Patches"].map(request.value(forHTTPHeaderField:)))

      return (200, ["Content-Type": "text/event-stream"], "")
    }
    defer { StubProtocol.handler = nil }

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())
    let stream = client.conversationStream("TEST-1")

    stream.start { _ in }
    defer { stream.stop() }

    var iterator = heard.makeAsyncIterator()

    #expect(await iterator.next() == ["refs", "grow"])
  }

  @Test func earlierMessagesAsksForPicturesByReference() async throws {
    let (heard, hearing) = AsyncStream<(String?, String?)>.makeStream()
    let body = #"""
      {"messages":[{"id":"m1","role":"user","text":"Earlier","images":[
        {"mimeType":"image/png","url":"/api/tickets/TEST-1/images/12/0","width":800,"height":600}]}],
      "before":"12"}
      """#

    StubProtocol.handler = { request in
      hearing.yield((request.url?.relativeString, request.value(forHTTPHeaderField: "X-Visor-Images")))

      return (200, ["Content-Type": "application/json"], body)
    }
    defer { StubProtocol.handler = nil }

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())
    let page = try await client.earlierMessages("TEST-1", before: "40")

    var iterator = heard.makeAsyncIterator()
    let seen = try #require(await iterator.next())

    #expect(seen.0 == "https://glados.aperture.example/api/tickets/TEST-1/earlier?before=40")
    #expect(seen.1 == "refs")
    #expect(page.before == "12")
    #expect(page.messages.first?.images?.first?.url == "/api/tickets/TEST-1/images/12/0")
    #expect(page.messages.first?.images?.first?.pixelSize == CGSize(width: 800, height: 600))
  }
}
