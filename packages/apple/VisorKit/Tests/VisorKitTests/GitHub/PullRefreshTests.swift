import Foundation
import Synchronization
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @MainActor
  @Test func refreshingAPullReadsGitHubAgainAndItsDiffAfterwards() async throws {
    let asked = Mutex<[String]>([])
    let pull = String(decoding: try fixture("github-pull.json"), as: UTF8.self)

    StubProtocol.handler = { @Sendable request in
      let url = request.url?.absoluteString ?? ""

      asked.withLock { $0.append(url.components(separatedBy: "/132").last ?? "") }

      return (200, ["Content-Type": "application/json"], url.hasSuffix("/diff") ? #"{"patch":""}"# : pull)
    }
    defer { StubProtocol.handler = nil }

    let queries = QueryStore(
      client: VisorClient(
        server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
        configuration: stubConfiguration()), disk: nil)
    let repository = "aperture/test-chambers"
    let diff = GitHubService.diff(repository, 132)

    _ = try await queries.fetch(diff)
    _ = try await queries.refreshPull(repository, 132)

    #expect(asked.withLock { $0 } == ["/diff", "?fresh=1"])
    #expect(!queries[GitHubService.pull(repository, 132)].stale)
    #expect(queries[diff].stale)
  }
}
