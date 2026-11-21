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

@Test func readsTheSessionsTabsAndPanes() throws {
  let json = """
    {"available":true,"keys":{"split-right":["ctrl+b","shift+5"]},"popups":["lazygit"],
     "sessions":[{"id":"session:1","label":"work","active":"window:2","windows":[
       {"id":"window:1","label":"code","focused":"block:a","zoomed":null,"panes":[
         {"id":"block:a","label":"shell","rect":[0,0,0.5,1],"floating":false},
         {"id":"block:b","label":"logs","rect":[0.5,0,0.5,1],"floating":false}]},
       {"id":"window:2","label":"","focused":"block:c","zoomed":null,"panes":[
         {"id":"block:c","label":"shell","rect":[0,0,1,1],"floating":false}]}]}]}
    """
  let rex = try JSONDecoder().decode(RexSessions.self, from: Data(json.utf8))

  #expect(rex.locate("block:b")?.index == 1)
  #expect(rex.locate("block:b")?.window.label == "code")
  #expect(rex.focused(in: "session:1") == "block:c")
  #expect(rex.keys["split-right"] == ["ctrl+b", "shift+5"])
  #expect(rex.popups == ["lazygit"])
}

@Test func readsAnOlderListWithoutTabs() throws {
  let json = #"{"available":true,"sessions":[{"id":"session:1","label":"work"}]}"#
  let rex = try JSONDecoder().decode(RexSessions.self, from: Data(json.utf8))

  #expect(rex.sessions.first?.windows == [])
  #expect(rex.keys.isEmpty)
}

@Test func writesTheOwnersKeysShort() {
  #expect(RexKeys.display(["ctrl+b", "shift+5"]) == "^b,%")
  #expect(RexKeys.display(["ctrl+b", "shift+'"]) == "^b,\"")
  #expect(RexKeys.display(["ctrl+b", "shift+tab"]) == "^b,⇤")
  #expect(RexKeys.display(["ctrl+b", "tab"]) == "^b,⇥")
  #expect(RexKeys.display(["ctrl+b", "shift+c"]) == "^b,C")
  #expect(RexKeys.display(["cmd+g"]) == "⌘g")
  #expect(RexKeys.display(["ctrl+b", "="]) == "^b,=")
  #expect(RexKeys.display(["ctrl+b", "shift++"]) == "^b,+")
}

@Test func asksForAnActionByItsName() throws {
  let body = try JSONEncoder().encode(RexAction(.popup, block: "block:a", name: "yazi"))
  let read = try JSONSerialization.jsonObject(with: body) as? [String: String]

  #expect(read == ["action": "popup", "block": "block:a", "name": "yazi"])
  #expect(RexAction(.popup, name: "yazi").keyName == "popup:yazi")
  #expect(RexAction(.splitRight).keyName == "split-right")
}
