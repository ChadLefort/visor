import Foundation
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @Test func aUsageRefreshAsksTheServerToReadAgainAndSaysWhichReadsAreStillLoading() async throws {
    let client = try stubbed("https://visor.example.com")

    StubProtocol.answer = (
      200, [:],
      #"""
      [{"state":"loading","providerId":"anthropic","family":"anthropic",
      "account":{"label":"Anthropic","status":"success",
      "observedAt":"2026-05-01T12:00:00.000Z","stale":false,"limits":[]},
      "observedAt":"2026-05-01T12:00:00.000Z","stale":false,"meters":[]}]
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
