import Foundation
import Testing

@testable import VisorKit

private func settings(_ fields: String) throws -> PushSettings {
  try decoded(#"{"publicKey":"key","devices":[],"apns":false\#(fields)}"#, as: PushSettings.self)
}

@Test func theSwitchWorksOnlyWhereTheServerHasARelayAndForwardsNowhere() throws {
  #expect(try settings(#","relayUrl":"https://visor.example.com/push""#).apnsSwitch == .available)
  #expect(try settings("").apnsSwitch == .noRelay)
  #expect(
    try settings(#","relayUrl":"https://visor.example.com/push","forward":"https://lead.example.com:3142""#)
      .apnsSwitch == .managed("lead.example.com"))
}
