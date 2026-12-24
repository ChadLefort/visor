import Foundation
import Testing
import VisorKit

@testable import Visor

/// Answers a pull request's reads only once all three of them have been asked.
private nonisolated final class PullStub: URLProtocol, @unchecked Sendable {
  private static let reads: Set = ["132", "diff", "viewed"]
  // oxlint-disable-next-line visor/comments -- URLSession starts every URLProtocol on one thread of its own
  nonisolated(unsafe) private static var waiting: [String: PullStub] = [:]

  static func configuration() -> URLSessionConfiguration {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [PullStub.self]

    return configuration
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let read = request.url?.lastPathComponent, Self.reads.contains(read) else {
      answer("{}")

      return
    }

    Self.waiting[read] = self

    guard Self.waiting.count == Self.reads.count else { return }

    for (read, stub) in Self.waiting { stub.answer(read == "viewed" ? #"{"paths":["b.ts"]}"# : #"{"patch":""}"#) }
  }

  override func stopLoading() {}

  private func answer(_ body: String) {
    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
    else { return }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
}

@MainActor
struct PullFilesModelTests {
  @Test(.timeLimit(.minutes(1)))
  func aPullsDetailDiffAndMarksAreAskedTogether() async throws {
    let app = AppModel(
      showing: VisorClient(
        server: Server(origin: try #require(URL(string: "https://pull-files.local:3141"))), cookie: nil,
        configuration: PullStub.configuration()))
    let model = PullFilesModel("aperture/test-chambers", 132)

    await model.load(app)

    #expect(model.files?.isEmpty == true)
    #expect(model.viewed == ["b.ts"])
  }
}
