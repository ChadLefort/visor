import Foundation
import Observation
import Testing
import VisorKit

@testable import Visor

/// A Visor that answers from VisorKit's captured fixtures: the dashboard's, Needs you's and a
/// conversation's streams, left open as live ones are, and 404 for everything else.
nonisolated final class FixtureVisor: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    do {
      guard let url = request.url else { throw URLError(.badURL) }

      if let events = try Self.events(at: url.path()) {
        answer(200, type: "text/event-stream", events)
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

  private static func fixture(_ name: String) throws -> Data {
    try Data(
      contentsOf: try #require(Bundle(for: FixtureVisor.self).url(forResource: "Fixtures/\(name)", withExtension: nil)))
  }

  @MainActor private static weak var activeApp: AppModel?

  @MainActor
  private static func client() throws -> VisorClient {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [FixtureVisor.self]

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))

    return VisorClient(server: server, cookie: nil, configuration: configuration)
  }

  /// Stops live streams and background polling started by `AppModel(showing:)`.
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
    await until { app.dashboard != nil && app.live.needsLoaded }

    return app
  }

  /// An isolated `AppModel` backed by the fixture protocol with background streams stopped immediately.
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
