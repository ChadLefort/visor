import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private final class AgentTranscriptStub: URLProtocol, @unchecked Sendable {
  nonisolated(unsafe) static var seen: URLRequest?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.seen = request

    let body = #"""
      {"agent":{"id":"42","role":"reviewer","assignment":"Check.","status":"running","statusLabel":"Working"},
      "messages":[{"id":"5:0","role":"user","text":"Shot","images":[
        {"mimeType":"image/png","url":"/api/tickets/PROJ-1/agents/42/images/5/0","width":40,"height":20}]}],
      "partial":"Reading…","tools":[]}
      """#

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

private struct ToneCase: Decodable {
  let name: String
  let color: String?
  let tone: String
}

@Test func agentTonesMatchSharedFixtures() throws {
  let cases: [ToneCase] = try sharedFixture("packages/shared/src/agents/agent-tones.fixtures.json")

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(StageAgent.tone(item.color) == item.tone, "\(item.name)")
  }
}

@Test func stageAgentDecodesWhatTheServerResolved() throws {
  let json = #"""
    {
      "id": "48384",
      "role": "implementer",
      "assignment": "Build side nav.",
      "agentName": "DESSA-Frontend",
      "color": "blue",
      "icon": "󰇄",
      "status": "running",
      "statusLabel": "Working",
      "background": true,
      "todo": "dash"
    }
    """#

  let agent = try JSONDecoder().decode(StageAgent.self, from: Data(json.utf8))

  #expect(agent.icon == "󰇄")
  #expect(agent.statusLabel == "Working")
  #expect(agent.todo == "dash")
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
  #expect(AgentTranscriptStub.seen?.value(forHTTPHeaderField: "X-Visor-Images") == "refs")
  #expect(result.messages.first?.images?.first?.url == "/api/tickets/PROJ-1/agents/42/images/5/0")
  #expect(result.messages.first?.images?.first?.pixelSize == CGSize(width: 40, height: 20))
  #expect(result.partial == "Reading…")
}
