import Foundation
import Synchronization
import Testing
import VisorKit

nonisolated final class StubVisor: URLProtocol, @unchecked Sendable {
  typealias Answer = @Sendable (URLRequest) -> (status: Int, body: String)?

  private static let answers = Mutex<[String: Answer]>([:])

  // oxlint-disable-next-line visor/comments -- suites run at the same time and share this class
  /// Answers are kept by host, so each suite needs hosts of its own. A nil answer leaves the request waiting.
  static func client(_ address: String, answer: @escaping Answer) throws -> VisorClient {
    let origin = try #require(URL(string: address))
    let host = try #require(origin.host())
    let configuration = URLSessionConfiguration.ephemeral

    answers.withLock { $0[host] = answer }
    configuration.protocolClasses = [StubVisor.self]

    return VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let host = url.host(), let answer = Self.answers.withLock({ $0[host] }) else {
      client?.urlProtocol(self, didFailWithError: URLError(.cannotFindHost))

      return
    }

    guard let (status, body) = answer(request),
      let response = HTTPURLResponse(
        url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
    else { return }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}
