import Foundation
import Testing

@testable import VisorKit

private final class AgentTranscriptStub: URLProtocol, @unchecked Sendable {
  nonisolated(unsafe) static var seen: URLRequest?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.seen = request

    let body =
      #"{"agent":{"id":"42","role":"reviewer","assignment":"Check.","status":"running"},"messages":[],"partial":"Reading…","tools":[]}"#

    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

@Test func stageAgentDecodesIconColorAndMapsToneLikeWeb() throws {
  let json = #"""
    {
      "id": "48384",
      "role": "implementer",
      "assignment": "Build side nav.",
      "agentName": "DESSA-Frontend",
      "color": "blue",
      "icon": "󰇄",
      "model": "anthropic/claude-opus-5-5",
      "thinking": "high",
      "status": "running",
      "background": true
    }
    """#

  let agent = try JSONDecoder().decode(StageAgent.self, from: Data(json.utf8))

  #expect(agent.icon == "󰇄")
  #expect(agent.tone == "blue")
  #expect(agent.statusLabel == "Working")
  #expect(StageAgent.tone("magenta") == "purple")
  #expect(StageAgent.tone("gray") == "muted")
  #expect(StageAgent.tone(nil) == "teal")
  #expect(StageAgent.tone("unknown") == "teal")
}

@Test func agentTranscriptDropsInitialAssignmentUnlessEarlierIsTrue() throws {
  let base = #"""
    {
      "agent": {
        "id": "7",
        "role": "reviewer",
        "assignment": "Check screenshots.",
        "status": "reported"
      },
      "messages": [
        { "id": "m1", "role": "user", "text": "Check screenshots.", "createdAt": "2026-12-04T00:00:00Z" },
        { "id": "m2", "role": "assistant", "text": "Looks good.", "createdAt": "2026-12-04T00:01:00Z" }
      ],
      "partial": "",
      "tools": []
    }
    """#

  let full = try JSONDecoder().decode(AgentTranscript.self, from: Data(base.utf8))

  #expect(full.logMessages.map(\.id) == ["m2"])

  let paged = base.replacingOccurrences(of: #""partial":"#, with: #""earlier": true, "partial":"#)
  let truncated = try JSONDecoder().decode(AgentTranscript.self, from: Data(paged.utf8))

  #expect(truncated.logMessages.map(\.id) == ["m1", "m2"])
}

@Test func agentTranscriptRequestHitsEscapedSubagentPath() async throws {
  let configuration = URLSessionConfiguration.ephemeral

  configuration.protocolClasses = [AgentTranscriptStub.self]

  let client = VisorClient(
    server: Server(origin: try #require(URL(string: "https://visor.example.com"))),
    cookie: nil,
    configuration: configuration)

  let result = try await client.agentTranscript("42", in: "PROJ-1")

  #expect(AgentTranscriptStub.seen?.httpMethod == "GET")
  #expect(AgentTranscriptStub.seen?.url?.path == "/api/tickets/PROJ-1/agents/42")
  #expect(result.partial == "Reading…")
}
