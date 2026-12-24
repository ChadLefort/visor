import Foundation
import Testing

@testable import VisorKit

struct BrowserRelayWireTests {
  @Test func decodesRelayCommandsFromStreamEvents() throws {
    let sendJSON =
      #"{"kind":"send","requestId":"r1","sessionId":"s1","method":"Page.navigate","params":{"url":"https://example.test"},"cdpSessionId":"c1"}"#
    let send = try #require(BrowserRelayCommand(ServerSentEvent(event: "command", data: sendJSON)))

    #expect(send.kind == .send)
    #expect(send.requestId == "r1")
    #expect(send.sessionId == "s1")
    #expect(send.method == "Page.navigate")
    #expect(send.params?["url"]?.string == "https://example.test")
    #expect(send.cdpSessionId == "c1")

    #expect(BrowserRelayCommand(ServerSentEvent(event: "ping", data: sendJSON)) == nil)
    #expect(BrowserRelayCommand(ServerSentEvent(event: "command", data: #"{"kind":"unknown"}"#)) == nil)
  }

  @Test func rawResultReplyPreservesJSONPayload() throws {
    let host = try #require(UUID(uuidString: "4a8f12c0-7d3e-4b2a-9c51-6e0f3d1a2b4c"))
    let body = try BrowserRelayWire.encodeRawResultReply(
      host: host, requestId: "req-1", resultJSON: Data(#"{"frameId":"main","count":2}"#.utf8))
    let parsed = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])

    #expect(parsed["host"] as? String == "4a8f12c0-7d3e-4b2a-9c51-6e0f3d1a2b4c")
    #expect(parsed["requestId"] as? String == "req-1")

    let result = try #require(parsed["result"] as? [String: Any])
    #expect(result["frameId"] as? String == "main")
    #expect(result["count"] as? Int == 2)
  }

  @Test func passesOnOnlyTheEventsVisorListensFor() {
    #expect(BrowserRelayWire.passesOn("Network.requestWillBeSent"))
    #expect(!BrowserRelayWire.passesOn("Network.dataReceived"))
  }

  @Test func anAgentCannotSayWhereDownloadsGo() {
    #expect(!BrowserRelayWire.admits("Page.setDownloadBehavior"))
    #expect(!BrowserRelayWire.admits("Browser.setDownloadBehavior"))
    #expect(BrowserRelayWire.admits("Page.navigate"))
  }

  @Test(arguments: [
    "Browser.setPermission", "Browser.grantPermissions", "Browser.resetPermissions", "Target.sendMessageToTarget",
    "Target.exposeDevToolsProtocol",
  ])
  func anAgentCannotAnswerForThePerson(method: String) {
    #expect(!BrowserRelayWire.admits(method))
  }

  @Test func rawEventPreservesMethodAndParams() throws {
    let host = try #require(UUID(uuidString: "4a8f12c0-7d3e-4b2a-9c51-6e0f3d1a2b4c"))
    let body = try BrowserRelayWire.encodeRawEvent(
      host: host, sessionId: "sess-1", method: "Target.attachedToTarget",
      paramsJSON: Data(#"{"sessionId":"child-1"}"#.utf8))
    let parsed = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])

    #expect(parsed["sessionId"] as? String == "sess-1")
    #expect(parsed["method"] as? String == "Target.attachedToTarget")
    #expect((parsed["params"] as? [String: Any])?["sessionId"] as? String == "child-1")
  }
}
