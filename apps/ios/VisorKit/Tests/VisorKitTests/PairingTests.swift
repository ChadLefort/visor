import CryptoKit
import Foundation
import Testing

@testable import VisorKit

@Test func readsAnAddAPhoneLink() throws {
  let hash = String(repeating: "ab", count: 32)
  let link = try #require(
    PairingLink(URL(string: "visor://pair?origin=https://visor-mac.local&ca=\(hash)&code=one-time")!))

  #expect(link.origin.absoluteString == "https://visor-mac.local")
  #expect(link.caURL?.absoluteString == "http://visor-mac.local:3140/phone/ca.der?code=one-time")
}

@Test func refusesLinksWithoutHttpsOrAWholeHash() {
  #expect(
    PairingLink(URL(string: "visor://pair?origin=http://visor.local&ca=\(String(repeating: "a", count: 64))&code=x")!)
      == nil)
  #expect(PairingLink(URL(string: "visor://pair?origin=https://visor.local&ca=abc&code=x")!) == nil)
}
