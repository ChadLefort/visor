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
  #expect(rex.locate("block:b")?.title == "work · tab 1 · logs")
  #expect(rex.locate("block:c")?.title == "work · tab 2 · shell")
  #expect(rex.focused(in: "session:1") == "block:c")
  #expect(rex.keys["split-right"] == ["ctrl+b", "shift+5"])
  #expect(rex.popups == ["lazygit"])
}

@Test func writesTheOwnersKeysInWords() {
  #expect(RexKeys.display(["ctrl+b", "shift+5"]) == "ctrl b, %")
  #expect(RexKeys.display(["ctrl+b", "shift+'"]) == "ctrl b, \"")
  #expect(RexKeys.display(["ctrl+b", "shift+tab"]) == "ctrl b, shift tab")
  #expect(RexKeys.display(["ctrl+b", "tab"]) == "ctrl b, tab")
  #expect(RexKeys.display(["ctrl+b", "shift+c"]) == "ctrl b, C")
  #expect(RexKeys.display(["cmd+g"]) == "cmd g")
  #expect(RexKeys.display(["ctrl+b", "="]) == "ctrl b, =")
  #expect(RexKeys.display(["ctrl+b", "shift++"]) == "ctrl b, +")
}

private func sent(_ action: RexAction) throws -> [String: Any] {
  try #require(
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(action.request(block: "block:a"))) as? [String: Any])
}

@Test func asksForAnActionByItsName() throws {
  #expect(try sent(.popup("yazi")) as? [String: String] == ["action": "popup", "block": "block:a", "name": "yazi"])
  #expect(
    try sent(.command(.splitRight)) as? [String: String] == ["action": "split-right", "block": "block:a"])
  #expect(RexAction.popup("yazi").keyName == "popup:yazi")
  #expect(RexAction.command(.splitRight).keyName == "split-right")
}

// The server's schema takes no pane for a tab's actions.
@Test func movesBetweenTabsWithoutAPane() throws {
  #expect(try sent(.command(.nextTab)) as? [String: String] == ["action": "next-tab"])
  #expect(try sent(.goToTab(3)) as? [String: AnyHashable] == ["action": "go-to-tab", "index": 3])
}

@Test func asksRexForANewAgentTab() throws {
  let read = try sent(.newAgent(agent: "pi", place: .home))

  #expect(read["action"] as? String == "new-agent")
  #expect(read["block"] as? String == "block:a")
  #expect(read["agent"] as? String == "pi")
  #expect((read["place"] as? [String: String]) == ["kind": "home"])
}
