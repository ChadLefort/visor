import Foundation
import Testing

@testable import VisorKit

@Suite("VNC DES authentication")
struct VncAuthTests {
  private static let challenge = Data(0..<16)

  @Test("Reverses bit order in each key byte")
  func bitReversal() {
    #expect(VncAuth.reverseBits(0x00) == 0x00)
    #expect(VncAuth.reverseBits(0xFF) == 0xFF)
    #expect(VncAuth.reverseBits(0x80) == 0x01)
    #expect(VncAuth.reverseBits(0x01) == 0x80)
    #expect(VncAuth.reverseBits(0x64) == 0x26)
  }

  @Test("Matches OpenSSL DES-ECB vectors for exact, short, long, and empty passwords")
  func desChallengeVectors() throws {
    let cases: [(password: String, expectedKey: String, expectedResponse: String)] = [
      ("demopass", "26a6b6f60e86cece", "723bef5568e54949727afab7f916576c"),
      ("secret", "cea6c64ea62e0000", "ee22539f33a5983ec12f9c2edbc995dd"),
      ("1234567890", "8c4ccc2cac6cec1c", "83dd2b4dbd04367f28578fdd5b142740"),
      ("", "0000000000000000", "491e890de9ace932838a49792f2213f3"),
    ]

    for entry in cases {
      let keyHex = VncAuth.desKey(from: entry.password).map { String(format: "%02x", $0) }.joined()
      #expect(keyHex == entry.expectedKey)

      let response = try VncAuth.response(challenge: Self.challenge, password: entry.password)
      let responseHex = response.map { String(format: "%02x", $0) }.joined()
      #expect(responseHex == entry.expectedResponse)
    }
  }

  @Test("Rejects challenges that are not 16 bytes")
  func rejectsShortChallenge() {
    #expect(throws: VncAuthError.invalidChallengeLength(15)) {
      _ = try VncAuth.response(challenge: Data(repeating: 0, count: 15), password: "demopass")
    }
  }

  @Test("VmDesktop never exposes password in descriptions")
  func redactsPasswordInDescription() {
    let desktop = VmDesktop(host: "127.0.0.1", port: 5901, password: "super-secret-password")

    #expect(!desktop.description.contains("super-secret-password"))
    #expect(!desktop.debugDescription.contains("super-secret-password"))
    #expect(desktop.description.contains("5901"))
  }
}
