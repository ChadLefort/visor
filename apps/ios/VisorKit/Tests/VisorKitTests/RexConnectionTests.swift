import Foundation
import Testing

@testable import VisorKit

@Test func readsARexTerminalsStream() {
  var parser = ServerSentEventParser()
  let stream =
    "event: snapshot\ndata: \(Data("GHOSTSNP".utf8).base64EncodedString())\n\n"
    + "event: resize\ndata: {\"cols\":120,\"rows\":40}\n\n"
    + "event: data\ndata: \(Data("ls\r\n".utf8).base64EncodedString())\n\n"
    + "event: exit\ndata: {}\n\n"

  #expect(
    parser.feed(Array(stream.utf8)).compactMap(RexConnection.output(from:)) == [
      .snapshot(Data("GHOSTSNP".utf8)), .resize(columns: 120, rows: 40), .data(Data("ls\r\n".utf8)), .exit,
    ])
}

@Test func skipsAMalformedRexEvent() {
  #expect(RexConnection.output(from: ServerSentEvent(event: "data", data: "%%%")) == nil)
  #expect(RexConnection.output(from: ServerSentEvent(event: "resize", data: "{}")) == nil)
}

@Test func readsTheSessionList() throws {
  let json = """
    {"available":true,"sessions":[{"id":"session:1","label":"work","terminals":[{"id":"block:2","label":"shell","placed":true}]}]}
    """
  let sessions = try JSONDecoder().decode(RexSessions.self, from: Data(json.utf8))

  #expect(sessions.sessions.first?.terminals.first?.label == "shell")
}
