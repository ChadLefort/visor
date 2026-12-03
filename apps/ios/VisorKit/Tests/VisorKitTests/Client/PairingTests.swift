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
  #expect(link.caURL?.absoluteString == "http://visor-mac.local:3140/phone/ca.der?code=one-time")
}

@Test func fetchesTheCAOnlyFromTheVisorsOwnHost() throws {
  let hash = String(repeating: "ab", count: 32)
  let url = try #require(
    URL(string: "visor://pair?origin=https://visor-mac.local&ca=\(hash)&code=c&caUrl=http://203.0.113.9/ca.der"))
  let link = try #require(PairingLink(url))

  #expect(link.origin.absoluteString == "https://visor-mac.local")
  #expect(link.caURL == nil)
}

@Test func saysWhenALinkWouldSwapTheCertificateForThisPhonesVisor() throws {
  let certificate = Data("fixture certificate".utf8)
  let hash = SHA256.hash(data: certificate).map { String(format: "%02x", $0) }.joined()
  let url = try #require(URL(string: "visor://pair?origin=https://visor-mac.local&ca=\(hash)&code=c"))
  let link = try #require(PairingLink(url))
  let origin = try #require(URL(string: "https://visor-mac.local"))

  #expect(link.offer(against: nil) == .newVisor)
  #expect(link.offer(against: Server(origin: try #require(URL(string: "https://other.local")))) == .newVisor)
  #expect(link.offer(against: Server(origin: origin, authority: certificate)) == .sameVisor)
  #expect(link.offer(against: Server(origin: origin, authority: Data("another".utf8))) == .newCertificate)
  #expect(link.offer(against: Server(origin: origin)) == .newCertificate)
}

@Test func writesAFingerprintAsAppleShowsOne() {
  #expect(CertificateFingerprint.shown("0a1b2c3d") == "0A 1B 2C 3D")
}

@Test(arguments: [
  "visor://pair?origin=http://visor.local&ca=\(String(repeating: "a", count: 64))&code=x",
  "visor://pair?origin=https://visor.local&ca=abc&code=x",
  "visor://pair?origin=https://visor.local&ca=\(String(repeating: "a", count: 64))",
])
func refusesLinksWithoutHttpsAWholeHashOrACode(link: String) throws {
  #expect(PairingLink(try #require(URL(string: link))) == nil)
}
