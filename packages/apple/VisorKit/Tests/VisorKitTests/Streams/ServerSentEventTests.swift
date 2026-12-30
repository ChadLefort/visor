import Foundation
import Testing

@testable import VisorKit

@Test func readsNamedEventsAcrossChunks() {
  var parser = ServerSentEventParser()
  let first = parser.feed(Data("event: dashboard\ndata: {\"a\"".utf8))
  let second = parser.feed(Data(":1}\n\n: comment\ndata: one\r\ndata: two\r\n\r\n".utf8))

  #expect(first.isEmpty)
  #expect(
    second == [
      ServerSentEvent(event: "dashboard", data: "{\"a\":1}"),
      ServerSentEvent(event: "message", data: "one\ntwo"),
    ])
}

@Test func ignoresBlocksWithoutData() {
  var parser = ServerSentEventParser()

  #expect(parser.feed(Data("event: ping\n\n".utf8)).isEmpty)
}

@Test func keepsMultibyteTextSplitAcrossChunks() {
  var parser = ServerSentEventParser()
  let bytes = Data("data: 👋\n\n".utf8)

  #expect(parser.feed(bytes[..<8]).isEmpty)
  #expect(parser.feed(bytes[8...]) == [ServerSentEvent(event: "message", data: "👋")])
}
