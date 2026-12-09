import Foundation
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @Test func aUsageRefreshAsksTheServerToReadAgainAndSaysWhichReadsAreStillLoading() async throws {
    StubProtocol.handler = nil

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: stubConfiguration())

    StubProtocol.answer = (
      200, [:],
      #"""
      [{"state":"loading","providerId":"anthropic","family":"anthropic","label":"Provider account limits",
      "account":{"label":"Anthropic","credentialSource":"pi-oauth","status":"success",
      "observedAt":"2026-05-01T12:00:00.000Z","cacheAgeMs":0,"stale":false,"limits":[]},
      "observedAt":"2026-05-01T12:00:00.000Z","cacheAgeMs":0,"stale":false}]
      """#
    )

    let usage = try await client.refreshUsage()

    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.absoluteString == "https://visor.example.com/api/usage/refresh")
    #expect(usage.count == 1)
    #expect(usage.first?.loading == true)
    #expect(usage.first?.answered == true)
  }
}
