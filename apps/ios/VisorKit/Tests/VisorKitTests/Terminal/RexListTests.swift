import Foundation
import Synchronization
import Testing

@testable import VisorKit

private nonisolated final class HeldVisor: URLProtocol, @unchecked Sendable {
  final class Visor: Sendable {
    let host: String
    let reads = Mutex(0)
    fileprivate let held = Mutex<[HeldVisor]>([])
    private let arrivals = AsyncStream.makeStream(of: Void.self)

    init(_ host: String) {
      self.host = "\(host).invalid"
      HeldVisor.visors.withLock { $0[self.host] = self }
    }

    var client: VisorClient {
      get throws {
        let configuration = URLSessionConfiguration.ephemeral

        configuration.protocolClasses = [HeldVisor.self]

        return VisorClient(
          server: Server(origin: try #require(URL(string: "http://\(host)"))), cookie: nil,
          configuration: configuration)
      }
    }

    func arrived() async {
      for await _ in arrivals.stream { return }
    }

    fileprivate func arrive(_ request: HeldVisor) {
      held.withLock { $0.append(request) }
      reads.withLock { $0 += 1 }
      arrivals.continuation.yield()
    }

    func answer() {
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
  }

  private static let visors = Mutex<[String: Visor]>([:])

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  private var visor: Visor? { request.url?.host().flatMap { host in Self.visors.withLock { $0[host] } } }

  override func startLoading() { visor?.arrive(self) }

  override func stopLoading() {
    let stopped = ObjectIdentifier(self)

    visor?.held.withLock { $0.removeAll { ObjectIdentifier($0) == stopped } }
  }
}

@MainActor
@Suite(.timeLimit(.minutes(1)))
struct RexListTests {
  @Test func aBurstOfLoadsWaitsForOneMoreRead() async throws {
    let visor = HeldVisor.Visor("burst")
    let client = try visor.client
    let list = RexList()
    let first = Task { await list.load(client) }

    await visor.arrived()

    let burst = (0..<5).map { _ in Task { await list.load(client) } }

    await Task.yield()
    visor.answer()
    await visor.arrived()
    visor.answer()
    await first.value
    for load in burst { await load.value }

    #expect(list.sessions?.sessions.isEmpty == true)
    #expect(visor.reads.withLock { $0 } == 2)
  }

  @Test func anotherVisorDoesNotWaitForTheLastOnesRead() async throws {
    let stuck = HeldVisor.Visor("stuck")
    let next = HeldVisor.Visor("next")
    let list = RexList()
    let stuckLoad = Task { await list.load(try stuck.client) }

    await stuck.arrived()

    let nextLoad = Task { await list.load(try next.client) }

    await next.arrived()
    next.answer()
    try await nextLoad.value
    try await stuckLoad.value

    #expect(list.sessions?.sessions.isEmpty == true)
  }

  @Test func attachingAnotherVisorClearsPreviousSessionsImmediately() async throws {
    let first = HeldVisor.Visor("first")
    let second = HeldVisor.Visor("second")
    let firstClient = try first.client
    let list = RexList()
    let read = Task { await list.load(firstClient) }

    await first.arrived()
    first.answer()
    await read.value
    #expect(list.sessions != nil)

    list.attach(try first.client)
    #expect(list.sessions != nil)

    let secondClient = try second.client

    list.attach(secondClient)
    #expect(list.sessions == nil)

    let secondRead = Task { await list.load(secondClient) }

    await second.arrived()
    second.answer()
    await secondRead.value
    #expect(list.sessions != nil)

    list.attach(nil)
    #expect(list.sessions == nil)
  }
}
