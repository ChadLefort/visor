import Foundation
import Synchronization
import Testing
import VisorKit

@testable import Visor

private nonisolated final class LinkedVisorStub: URLProtocol, @unchecked Sendable {
  struct Fixture: Sendable {
    let url: String
    let name: String
    let peerURL: String
    let peerName: String
    let sessionID: String
    let blockID: String

    func body(for path: String) -> Data {
      switch path {
      case "/api/link":
        Data(
          #"""
          {"linked":true,"self":"\#(url)","members":[
            {"url":"\#(url)","name":"\#(name)"},
            {"url":"\#(peerURL)","name":"\#(peerName)"}]}
          """#.utf8)
      case "/api/link/now":
        Data(
          #"""
          [{"instance":{"url":"\#(peerURL)","name":"\#(peerName)"},"items":[]}]
          """#.utf8)
      case "/api/rex/sessions":
        Data(
          #"""
          {"available":true,"keys":{},"popups":[],"sessions":[
            {"id":"\#(sessionID)","label":"\#(name)","windows":[
              {"id":"w1","label":"\#(name)","focused":"\#(blockID)",
               "layout":{"pane":"\#(blockID)"},"panes":[
                {"id":"\#(blockID)","paneKey":"\#(blockID)","label":"\#(name)",
                 "status":"idle","rect":[0,0,1,1],"floating":false}]}]}]}
          """#.utf8)
      case "/api/terminals/agents":
        Data(#"{"agents":[]}"#.utf8)
      default:
        Data(#"{}"#.utf8)
      }
    }
  }

  private static let fixtures = Mutex<[String: Fixture]>([:])

  static func client(for fixture: Fixture) throws -> VisorClient {
    let origin = try #require(URL(string: fixture.url))
    let host = try #require(origin.host())

    fixtures.withLock { $0[host] = fixture }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [LinkedVisorStub.self]

    return VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let host = url.host(),
      let fixture = Self.fixtures.withLock({ $0[host] }),
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1",
        headerFields: ["Content-Type": "application/json"])
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: fixture.body(for: url.path))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

@MainActor
@Suite(.timeLimit(.minutes(1)))
struct RexMachinesTests {
  @Test func switchingVisorsNeverDuplicatesHostsOrRoutesToTheWrongVisor() async throws {
    let cake = LinkMember(url: "http://cake.rex-machines.invalid", name: "Cake")
    let mac = LinkMember(url: "http://mac.rex-machines.invalid", name: "Mac M3")
    let cakeClient = try LinkedVisorStub.client(
      for: .init(
        url: cake.url, name: cake.name, peerURL: mac.url, peerName: mac.name,
        sessionID: "session:cake", blockID: "block:cake"))
    let macClient = try LinkedVisorStub.client(
      for: .init(
        url: mac.url, name: mac.name, peerURL: cake.url, peerName: cake.name,
        sessionID: "session:mac", blockID: "block:mac"))

    let app = AppModel(showing: cakeClient)

    app.group.keep(macClient, for: mac)
    await app.group.load()
    await app.terminals.rex.load(cakeClient)

    let machines = RexMachines()

    await machines.loadOthers(app)

    let onCake = machines.hosts(app, order: "")

    #expect(onCake.map(\.id) == [cake.url, mac.url])
    #expect(Set(onCake.map(\.id)).count == onCake.count)
    #expect(linkedSessions(onCake) == ["session:mac"])

    await app.switchTo(mac)

    let midSwitch = machines.hosts(app, order: "")

    #expect(app.terminals.rex.sessions == nil)
    #expect(app.group.link == nil)
    #expect(Set(midSwitch.map(\.id)).count == midSwitch.count)
    #expect(midSwitch.allSatisfy { if case .linked = $0 { false } else { true } })

    await app.group.load()
    await app.terminals.rex.load(macClient)
    await machines.loadOthers(app)

    let onMac = machines.hosts(app, order: "")

    #expect(onMac.map(\.id) == [mac.url, cake.url])
    #expect(Set(onMac.map(\.id)).count == onMac.count)
    #expect(linkedSessions(onMac) == ["session:cake"])
    #expect(try await app.paneClient(nil).server.origin == macClient.server.origin)
    #expect(try await app.paneClient(cake).server.origin == cakeClient.server.origin)

    app.switchHome()

    let returningHome = RexMachines().hosts(app, order: "")

    #expect(app.terminals.rex.sessions?.sessions.map(\.id) == ["session:cake"])
    #expect(app.group.link?.selfURL == cake.url)
    #expect(returningHome.map(\.id) == [cake.url, mac.url])
    #expect(linkedSessions(returningHome) == ["session:mac"])

    await app.group.load()
    await app.terminals.rex.load(cakeClient)
    await machines.loadOthers(app)

    let backOnCake = machines.hosts(app, order: "")

    #expect(backOnCake.map(\.id) == [cake.url, mac.url])
    #expect(Set(backOnCake.map(\.id)).count == backOnCake.count)
    #expect(linkedSessions(backOnCake) == ["session:mac"])
    #expect(try await app.paneClient(nil).server.origin == cakeClient.server.origin)
    #expect(try await app.paneClient(mac).server.origin == macClient.server.origin)
  }

  private func linkedSessions(_ hosts: [RexHost]) -> [String] {
    hosts.flatMap { host in
      guard case .linked(let linked) = host else { return [String]() }

      return linked.reach.sessions.map(\.id)
    }
  }
}
