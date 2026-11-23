import CryptoKit
import Foundation
import Testing

@testable import VisorKit

@Test func readsAnAddAPhoneLink() throws {
  let hash = String(repeating: "ab", count: 32)
  let url = try #require(
    URL(
      string:
        "visor://pair?origin=https://visor-mac.local&ca=\(hash)&code=one-time&caUrl=http%3A%2F%2Fvisor-mac.local%3A3140%2Fphone%2Fca.der%3Fcode%3Done-time"
    ))
  let link = try #require(PairingLink(url))

  #expect(link.origin.absoluteString == "https://visor-mac.local")
  #expect(link.caURL.absoluteString == "http://visor-mac.local:3140/phone/ca.der?code=one-time")
}

@Test(arguments: [
  "visor://pair?origin=http://visor.local&ca=\(String(repeating: "a", count: 64))&code=x",
  "visor://pair?origin=https://visor.local&ca=abc&code=x",
  "visor://pair?origin=https://visor.local&ca=\(String(repeating: "a", count: 64))&code=x",
])
func refusesLinksWithoutHttpsOrAWholeHash(link: String) throws {
  #expect(PairingLink(try #require(URL(string: link))) == nil)
}
