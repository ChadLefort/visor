import Foundation
import Testing

@testable import VisorKit

struct PiForkTests {
  private func result(_ json: String) throws -> PiForkResult {
    try VisorClient.decoder.decode(PiForkResult.self, from: Data(json.utf8))
  }

  @Test func aMadeForkCarriesItsMessageCount() throws {
    let made = try result(
      """
      {"id":"fork-1","ticketKey":"TEST-431","checkpointId":"cp-2","createdAt":"2026-12-17T10:00:00.000Z",
       "contextScope":"main-current-context","messageCount":12,"sha256":"\(String(repeating: "a", count: 64))",
       "bytes":2048}
      """)

    guard case .made(let fork) = made else {
      Issue.record("Expected a fork, got \(made)")
      return
    }

    #expect(fork.id == "fork-1")
    #expect(fork.messageCount == 12)
  }

  @Test func aRejectionNamesTheRequestAndCheckpointItRefused() throws {
    let stale = try result(
      #"{"kind":"rejected","code":"STALE_CHECKPOINT","requestId":"request-1","checkpointId":"cp-1"}"#)

    #expect(stale == .stale(requestId: "request-1", checkpointId: "cp-1"))
  }
}
