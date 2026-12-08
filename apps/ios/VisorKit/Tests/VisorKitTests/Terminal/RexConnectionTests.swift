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
         {"id":"block:a","paneKey":"rex:session:1:block:a","label":"claude","program":"claude","chatHarness":"claude","status":"working","rect":[0,0,0.5,1],"floating":false},
         {"id":"block:b","paneKey":"rex:session:1:block:b","label":"logs","status":"blocked","rect":[0.5,0,0.5,1],"floating":false}]},
       {"id":"window:2","label":"","focused":"block:c","zoomed":null,"panes":[
         {"id":"block:c","paneKey":"rex:session:1:block:c","label":"shell","status":"idle","rect":[0,0,1,1],"floating":false}]}]}]}
    """
  let rex = try JSONDecoder().decode(RexSessions.self, from: Data(json.utf8))

  #expect(rex.locate("block:b")?.index == 1)
  #expect(rex.locate("block:b")?.window.label == "code")
  #expect(rex.locate("block:b")?.title == "work · tab 1 · logs")
  #expect(rex.locate("block:c")?.title == "work · tab 2 · shell")
  #expect(rex.focused(in: "session:1") == "block:c")
  #expect(rex.keys["split-right"] == ["ctrl+b", "shift+5"])
  #expect(rex.popups == ["lazygit"])
  #expect(rex.sessions[0].windows.map { $0.name(1) } == ["code", "shell"])
  #expect(rex.locate("block:b")?.pane.status == .blocked)
  #expect(rex.locate("block:a")?.pane.chatHarness == "claude")
}

@Test func readsAPanesStatusAndCallsOneItDoesntKnowIdle() throws {
  func decoded(_ word: String) throws -> RexStatus {
    try JSONDecoder().decode([RexStatus].self, from: Data("[\"\(word)\"]".utf8))[0]
  }

  #expect(try decoded("working") == .working)
  #expect(try decoded("asleep") == .idle)
  #expect(Set(RexStatus.allCases.map(\.rawValue)) == Set(Contract.shared.terminal.rexStatuses))
}

@Test func readsAStatusEventAndSkipsOneItCantRead() {
  let event = ServerSentEvent(event: "status", data: #"{"block":"block:a","status":"working"}"#)

  #expect(RexConnection.status(from: event)?.block == "block:a")
  #expect(RexConnection.status(from: event)?.status == .working)
  #expect(RexConnection.status(from: ServerSentEvent(event: "status", data: "{}")) == nil)
  #expect(RexConnection.status(from: ServerSentEvent(event: "ping", data: "{}")) == nil)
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

/// The bodies `packages/shared/src/rex/rex.test.ts` checks the server keeps whole.
private struct RexBodies: Decodable {
  let block: String
  let sent: [JSONValue]
}

private func action(_ body: JSONValue) throws -> RexAction {
  let name = try #require(body["action"]?.string)

  switch name {
  case "go-to-tab": return .goToTab(Int(try #require(body["index"]?.number)))
  case "popup": return .popup(try #require(body["name"]?.string))
  case "new-agent":
    let place = try #require(body["place"])
    let at: AgentPlace =
      switch place["kind"]?.string {
      case "home": .home
      case "here": .here
      default: .project(try #require(place["path"]?.string))
      }

    return .newAgent(agent: try #require(body["agent"]?.string), place: at)
  case "close-session": return .closeSession
  case "rename-session": return .renameSession(try #require(body["label"]?.string))
  case "close-window": return .closeWindow(try #require(body["window"]?.string))
  case "rename-window":
    return .renameWindow(try #require(body["window"]?.string), label: try #require(body["label"]?.string))
  case "rename-block":
    return .renameBlock(try #require(body["block"]?.string), label: try #require(body["label"]?.string))
  case "move-pane":
    let side = try #require(body["side"]?.string)

    return .movePane(
      try #require(body["block"]?.string), onto: try #require(body["target"]?.string),
      side: try #require(RexDropSide(rawValue: side)))
  case "break-out": return .breakOut(try #require(body["block"]?.string))
  case "move-session": return .moveSession(before: body["before"]?.string)
  case "move-window": return .moveWindow(try #require(body["window"]?.string), before: body["before"]?.string)
  default: return .command(try #require(RexCommand(rawValue: name)))
  }
}

@Test func asksForEachActionAsTheServerReadsIt() throws {
  let bodies = try sharedFixture("packages/shared/src/rex/rex-actions.fixtures.json", as: RexBodies.self)

  for body in bodies.sent {
    let request = try action(body).request(block: bodies.block)

    #expect(try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(request)) == body)
  }

  #expect(Set(bodies.sent.compactMap { $0["action"]?.string }) == Set(Contract.shared.terminal.rexActions))
}

@Test func namesAPopupKeyByItsPopup() {
  #expect(RexAction.popup("yazi").keyName == "popup:yazi")
  #expect(RexAction.command(.splitRight).keyName == "split-right")
}

@Test func picksTheSideOfARowNearestTheFinger() {
  let row = CGSize(width: 360, height: 60)

  #expect(RexDropSide(nearest: CGPoint(x: 20, y: 30), in: row) == .left)
  #expect(RexDropSide(nearest: CGPoint(x: 340, y: 30), in: row) == .right)
  // Measured as fractions, so a wide row's top and bottom halves aren't lost to its sides.
  #expect(RexDropSide(nearest: CGPoint(x: 180, y: 5), in: row) == .top)
  #expect(RexDropSide(nearest: CGPoint(x: 180, y: 55), in: row) == .bottom)
  #expect(RexDropSide(nearest: CGPoint(x: 100, y: 30), in: .zero) == .left)
}

@Test func anEmptyNameAsksRexForItsDefault() throws {
  let request = RexAction.renameWindow("window:2", label: "").request(block: nil)
  let sent = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(request))

  #expect(sent["action"]?.string == "rename-window")
  #expect(sent["label"]?.string == "")
}
