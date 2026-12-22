import Foundation
import JavaScriptCore
import Testing

@testable import VisorKit

struct DevToolsLinkTests {
  private struct Page {
    let context: JSContext

    init() throws {
      context = try #require(JSContext())
      context.evaluateScript(
        """
        var window = this, sent = [], heard = [], document = { addEventListener() {} }, inspected;
        var InspectorFrontendAPI = { setInspectedTabId(id) { inspected = id; } };
        window.\(DevToolsLink.binding) = (text) => sent.push(text);
        \(DevToolsLink.script(tab: 7))
        var socket = new WebSocket('ws://visor'), opened = false;
        socket.onopen = () => { opened = true; };
        socket.onmessage = ({ data }) => heard.push(data);
        """)
    }

    func run(_ script: String) { context.evaluateScript(script) }

    func list(_ name: String) -> [String] { context.objectForKeyedSubscript(name).toArray() as? [String] ?? [] }

    @discardableResult
    func answer(_ method: String, _ result: String) throws -> NSDictionary {
      let asked = try object(list("sent").last)

      #expect(asked["method"] as? String == method)
      run(try DevToolsLink.receive(#"{"id":\#(asked["id"] ?? 0),"result":\#(result)}"#))

      return asked
    }

    func object(_ text: String?) throws -> NSDictionary {
      let json = Data(try #require(text).utf8)

      return try #require(try JSONSerialization.jsonObject(with: json) as? NSDictionary)
    }
  }

  @Test func theToolsConnectOnceTheirSessionIsAttached() throws {
    let page = try Page()

    #expect(page.list("sent") == ["session"])
    #expect(page.context.evaluateScript("opened").toBool() == false)

    page.run(try DevToolsLink.attach("s1"))

    #expect(page.context.evaluateScript("opened").toBool())
  }

  @Test func extensionsAreToldWhichTabTheToolsInspect() throws {
    let page = try Page()

    #expect(page.context.evaluateScript("inspected").toInt32() == 7)
  }

  @Test func messagesCarryTheToolsSessionAndFramesKeepTheirOwn() throws {
    let page = try Page()

    page.run(try DevToolsLink.attach("s1"))
    page.run(#"socket.send('{"id":1,"method":"DOM.enable"}')"#)
    page.run(#"socket.send('{"id":2,"method":"DOM.enable","sessionId":"f"}')"#)
    page.run(try DevToolsLink.receive(#"{"id":1,"result":{"text":"it's \"quoted\"\n"},"sessionId":"s1"}"#))
    page.run(try DevToolsLink.receive(#"{"id":2,"result":{},"sessionId":"f"}"#))

    #expect(try page.object(page.list("sent")[1])["sessionId"] as? String == "s1")
    #expect(try page.object(page.list("sent")[2])["sessionId"] as? String == "f")
    #expect(
      try page.object(page.list("heard")[0]) == ["id": 1, "result": ["text": "it's \"quoted\"\n"]] as NSDictionary)
    #expect(try page.object(page.list("heard")[1])["sessionId"] as? String == "f")
  }

  @Test func inspectingWaitsForTheOverlayAndRevealsTheElementInAScrolledZoomedPage() throws {
    let page = try Page()

    page.run(try DevToolsLink.attach("s1"))
    page.run(DevToolsLink.inspect(CGPoint(x: 100, y: 50)))

    #expect(page.list("sent").count == 1)

    page.run(#"socket.send('{"id":1,"method":"Overlay.enable"}')"#)

    let metrics = try page.object(page.list("sent").last)

    #expect(metrics["method"] as? String == "Page.getLayoutMetrics")

    page.run(
      try DevToolsLink.receive(
        #"{"id":\#(metrics["id"] ?? 0),"result":{"cssVisualViewport":{"pageX":10,"pageY":300,"zoom":2}}}"#))

    let asked = try page.object(page.list("sent").last)

    #expect(asked["params"] as? NSDictionary == ["x": 60, "y": 325])

    page.run(try DevToolsLink.receive(#"{"id":\#(asked["id"] ?? 0),"result":{"backendNodeId":7}}"#))
    try page.answer("DOM.describeNode", #"{"node":{"nodeName":"P"}}"#)

    #expect(
      try page.object(page.list("heard").last)
        == ["method": "Overlay.inspectNodeRequested", "params": ["backendNodeId": 7]] as NSDictionary)
  }

  private func inspectedFrame(at point: CGPoint) throws -> Page {
    let page = try Page()

    page.run(try DevToolsLink.attach("s1"))
    page.run(DevToolsLink.inspect(point))
    page.run(#"socket.send('{"id":1,"method":"Overlay.enable"}')"#)
    try page.answer("Page.getLayoutMetrics", #"{"cssVisualViewport":{"pageX":0,"pageY":0}}"#)
    try page.answer("DOM.getNodeForLocation", #"{"backendNodeId":7}"#)
    try page.answer("DOM.describeNode", #"{"node":{"nodeName":"IFRAME","frameId":"F"}}"#)
    try page.answer(
      "DOM.getBoxModel",
      """
      {"model":{"content":[50,60,250,60,250,160,50,160],"border":[40,50,260,50,260,170,40,170],
      "width":440,"height":240}}
      """)

    return page
  }

  @Test func anElementInAnotherSitesFrameIsRevealedByThatFramesSession() throws {
    let page = try inspectedFrame(at: CGPoint(x: 100, y: 80))
    let asked = page.list("sent").count

    page.run(
      try DevToolsLink.receive(
        #"{"method":"Target.attachedToTarget","params":{"sessionId":"f","targetInfo":{"targetId":"F"}},"sessionId":"s1"}"#
      ))

    #expect(page.list("sent").count == asked)

    page.run(#"socket.send('{"id":2,"method":"Overlay.enable","sessionId":"f"}')"#)
    try page.answer("Page.getLayoutMetrics", #"{"cssVisualViewport":{"pageX":0,"pageY":500,"zoom":2}}"#)

    let located = try page.answer("DOM.getNodeForLocation", #"{"backendNodeId":9}"#)

    #expect(located["sessionId"] as? String == "f")
    #expect(located["params"] as? NSDictionary == ["x": 100, "y": 540], "the frame is drawn at half its size")

    try page.answer("DOM.describeNode", #"{"node":{"nodeName":"BUTTON"}}"#)

    #expect(
      try page.object(page.list("heard").last)
        == ["method": "Overlay.inspectNodeRequested", "params": ["backendNodeId": 9], "sessionId": "f"] as NSDictionary)
  }

  @Test func theEdgeOfAFrameIsTheFrameElementItself() throws {
    let page = try inspectedFrame(at: CGPoint(x: 45, y: 80))

    #expect(
      try page.object(page.list("heard").last)
        == ["method": "Overlay.inspectNodeRequested", "params": ["backendNodeId": 7]] as NSDictionary)
  }

  @Test func onlyMessagesTheSessionAndWebPagesAreAskedFor() {
    #expect(DevToolsLink.Asked("session") == .session)
    #expect(DevToolsLink.Asked(#"{"id":1}"#) == .message(#"{"id":1}"#))
    #expect(DevToolsLink.Asked("https://example.com/a") == URL(string: "https://example.com/a").map { .page($0) })
    #expect(DevToolsLink.Asked("file:///etc/hosts") == nil)
  }
}
