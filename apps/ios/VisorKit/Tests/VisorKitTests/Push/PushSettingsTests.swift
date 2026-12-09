import Foundation
import Testing

@testable import VisorKit

private func settings(_ fields: String) throws -> PushSettings {
  try JSONDecoder().decode(
    PushSettings.self, from: Data(#"{"publicKey":"key","devices":[],"apns":false\#(fields)}"#.utf8))
}

@Test func theSwitchWorksOnlyWhereTheServerHasARelayAndForwardsNowhere() throws {
  #expect(try settings(#","relayUrl":"https://visor.example.com/push""#).apnsSwitch == .available)
  #expect(try settings("").apnsSwitch == .noRelay)
  #expect(
    try settings(#","relayUrl":"https://visor.example.com/push","forward":"https://lead.example.com:3142""#)
      .apnsSwitch == .managed("lead.example.com"))
}
