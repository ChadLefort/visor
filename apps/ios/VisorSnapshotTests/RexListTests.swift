import Foundation
import Synchronization
import Testing
import VisorKit

@testable import Visor

private nonisolated final class HeldVisor: URLProtocol, @unchecked Sendable {
  static let held = Mutex<[HeldVisor]>([])
  static let reads = Mutex(0)
  static let arrivals = AsyncStream.makeStream(of: Void.self)

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.held.withLock { $0.append(self) }
    Self.reads.withLock { $0 += 1 }
    Self.arrivals.continuation.yield()
  }

  override func stopLoading() {
    let stopped = ObjectIdentifier(self)

    Self.held.withLock { $0.removeAll { ObjectIdentifier($0) == stopped } }
  }

  static func answer() {
    let waiting = held.withLock { held in
      defer { held = [] }

      return held
    }

    for request in waiting {
      guard let url = request.request.url,
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)
      else { continue }

      request.client?.urlProtocol(request, didReceive: response, cacheStoragePolicy: .notAllowed)
      request.client?.urlProtocol(
        request, didLoad: Data(#"{"available":true,"keys":{},"popups":[],"sessions":[]}"#.utf8))
      request.client?.urlProtocolDidFinishLoading(request)
    }
  }

  static func arrived() async {
    for await _ in arrivals.stream { return }
  }

  static func client(_ host: String) throws -> VisorClient {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [HeldVisor.self]

    return VisorClient(
      server: Server(origin: try #require(URL(string: "http://\(host).invalid"))), cookie: nil,
      configuration: configuration)
  }
}

@MainActor
@Suite(.serialized, .timeLimit(.minutes(1)))
struct RexListTests {
  @Test func aBurstOfLoadsWaitsForOneMoreRead() async throws {
    HeldVisor.reads.withLock { $0 = 0 }

    let list = RexList()
    let client = try HeldVisor.client("burst")
    let first = Task { await list.load(client) }

    await HeldVisor.arrived()

    let burst = (0..<5).map { _ in Task { await list.load(client) } }

    await Task.yield()
    HeldVisor.answer()
    await HeldVisor.arrived()
    HeldVisor.answer()
    await first.value
    for load in burst { await load.value }

    #expect(list.sessions?.sessions.isEmpty == true)
    #expect(HeldVisor.reads.withLock { $0 } == 2)
  }

  @Test func anotherVisorDoesNotWaitForTheLastOnesRead() async throws {
    let list = RexList()
    let stuckClient = try HeldVisor.client("stuck")
    let nextClient = try HeldVisor.client("next")
    let stuck = Task { await list.load(stuckClient) }

    await HeldVisor.arrived()

    let next = Task { await list.load(nextClient) }

    await HeldVisor.arrived()
    HeldVisor.answer()
    await next.value
    await stuck.value

    #expect(list.sessions?.sessions.isEmpty == true)
  }
}
