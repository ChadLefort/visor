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

  /// A file from VisorKit's fixtures, which this bundle carries as they are.
  private static func fixture(_ name: String) throws -> Data {
    try Data(
      contentsOf: try #require(Bundle(for: FixtureVisor.self).url(forResource: "Fixtures/\(name)", withExtension: nil)))
  }

  /// The app showing this Visor, once its dashboard and Needs you have arrived.
  @MainActor
  static func app() async throws -> AppModel {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [FixtureVisor.self]

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))
    let app = AppModel(showing: VisorClient(server: server, cookie: nil, configuration: configuration))

    await until { app.dashboard != nil && app.live.needsLoaded }

    return app
  }
}

/// Returns once `condition` holds, waking each time what it reads changes.
@MainActor
func until(_ condition: @escaping @MainActor () -> Bool) async {
  for await met in Observations(condition) where met { return }
}
