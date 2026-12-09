import Foundation
import Observation
import Testing
import VisorKit

@testable import Visor

nonisolated final class FixtureVisor: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    do {
      guard let url = request.url else { throw URLError(.badURL) }

      if let events = try Self.events(at: url.path()) {
        answer(200, type: "text/event-stream", events)
      } else if url.path() == "/api/rex/sessions" {
        answer(200, type: "application/json", Self.rexSessions)
        client?.urlProtocolDidFinishLoading(self)
      } else if url.path() == "/api/repositories/worktrees" {
        answer(200, type: "application/json", Self.worktrees())
        client?.urlProtocolDidFinishLoading(self)
      } else if url.path() == "/api/models/available" {
        answer(200, type: "application/json", try Self.fixture("models.json"))
        client?.urlProtocolDidFinishLoading(self)
      } else if url.path() == "/api/setup/models" {
        answer(200, type: "application/json", try Self.fixture("model-logins.json"))
        client?.urlProtocolDidFinishLoading(self)
      } else if url.path().hasPrefix("/api/tickets/"), url.path().hasSuffix("/context-burden") {
        answer(200, type: "application/json", try Self.fixture("context-burden.json"))
        client?.urlProtocolDidFinishLoading(self)
      } else {
        answer(404, type: "application/json", Data(#"{"error":"Not in the fixtures."}"#.utf8))
        client?.urlProtocolDidFinishLoading(self)
      }
    } catch {
      client?.urlProtocol(self, didFailWithError: error)
    }
  }

  override func stopLoading() {}

  private func answer(_ status: Int, type: String, _ body: Data) {
    guard
      let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type])
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: body)
  }

  private static func events(at path: String) throws -> Data? {
    switch path {
    case "/api/events":
      let dashboard = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
      let lines = dashboard.split(separator: "\n").map { "data: \($0)" }.joined(separator: "\n")

      return Data("event: dashboard\n\(lines)\n\n".utf8)
    case "/api/needs/events":
      return try fixture("needs.sse")
    case let path where path.hasPrefix("/api/tickets/") && path.hasSuffix("/events"):
      return try fixture("conversation.sse")
    default:
      return nil
    }
  }

  private static let rexSessions = Data(
    #"""
    {"available":true,"keys":{},"popups":[],"sessions":[{"id":"session:1","label":"work","active":"window:1",
     "windows":[{"id":"window:1","label":"","focused":"block:a",
       "layout":{"split":{"direction":"horizontal","ratio":0.55,"before":{"pane":"block:a"},
         "after":{"split":{"direction":"vertical","ratio":0.5,"before":{"pane":"block:b"},"after":{"pane":"block:c"}}}}},
       "panes":[
       {"id":"block:a","paneKey":"rex:a","label":"Claude Code","program":"claude","status":"working",
        "rect":[0,0,0.55,1],"floating":false},
       {"id":"block:b","paneKey":"rex:b","label":"dev server","program":"bun","status":"idle",
        "rect":[0.55,0,0.45,0.5],"floating":false},
       {"id":"block:c","paneKey":"rex:c","label":"logs","program":"tail","status":"done",
        "rect":[0.55,0.5,0.45,0.5],"floating":false},
       {"id":"block:d","paneKey":"rex:d","label":"lazygit","program":"lazygit","status":"blocked",
        "rect":[0.3,0.55,0.4,0.4],"floating":true}]},
       {"id":"window:2","label":"dev","focused":"block:e",
       "layout":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"block:e"},"after":{"pane":"block:f"}}},
       "panes":[
       {"id":"block:e","paneKey":"rex:e","label":"vite","program":"bun","status":"idle",
        "rect":[0,0,0.5,1],"floating":false},
       {"id":"block:f","paneKey":"rex:f","label":"shell","program":null,"status":"idle",
        "rect":[0.5,0,0.5,1],"floating":false}]}]}]}
    """#.utf8)

  static func fixture(_ name: String) throws -> Data {
    try Data(
      contentsOf: try #require(Bundle(for: FixtureVisor.self).url(forResource: "Fixtures/\(name)", withExtension: nil)))
  }

  // oxlint-disable-next-line visor/comments -- relative dates format against the real clock
  // Used two hours before now, so the sheet reads the same relative time on any day the snapshots run.
  private static func worktrees() -> Data {
    let used = ISO8601.string(.now.addingTimeInterval(-2 * 60 * 60))

    return Data(
      #"""
      [{"path":"/tmp/visor-demo/home/development/test-chambers.worktrees/TEST-431-add-greeting-banner",
        "branch":"TEST-431-add-greeting-banner","ticket":"TEST-431","usedAt":"\#(used)"},
       {"path":"/tmp/visor-demo/home/development/test-chambers.worktrees/spike-chamber-sounds",
        "branch":"spike-chamber-sounds"}]
      """#.utf8)
  }

  @MainActor private static weak var activeApp: AppModel?

  @MainActor
  private static func client() throws -> VisorClient {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [FixtureVisor.self]

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))

    return VisorClient(server: server, cookie: nil, configuration: configuration)
  }

  @MainActor
  static func stop(_ app: AppModel) {
    app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
    app.group.forget()
  }

  /// The tests run inside the app, so whatever the simulator's Visor last saved (tab places, the
  /// slide-out order, the shown instance, views' `@AppStorage`) goes first. `PlaceStore.shared`
  /// read its defaults once already, so it's reset as well.
  @MainActor
  private static func forgetDefaults() throws {
    UserDefaults.standard.removePersistentDomain(forName: try #require(Bundle.main.bundleIdentifier))
    PlaceStore.shared.reset()
  }

  @MainActor
  static func app() async throws -> AppModel {
    if let previous = activeApp { stop(previous) }

    try forgetDefaults()

    let app = AppModel(showing: try client())

    activeApp = app
    await until { app.dashboard != nil && app.live.needsLoaded && !app.catalog.models.isEmpty }

    return app
  }

  @MainActor
  static func idleApp() throws -> AppModel {
    if let previous = activeApp { stop(previous) }

    try forgetDefaults()

    let app = AppModel(showing: try client())

    stop(app)

    return app
  }
}

@MainActor
func until(_ condition: @escaping @MainActor () -> Bool) async {
  for await met in Observations(condition) where met { return }
}
