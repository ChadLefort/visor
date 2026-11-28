import CryptoKit
import Foundation
import Testing

@testable import VisorKit

private struct EnvelopeFixtures: Decodable {
  struct Case: Decodable, Sendable, CustomTestStringConvertible {
    let plaintext: PushAlert
    let enc: String

    var testDescription: String { plaintext.title }
    var beforeExpiry: Date { Date(timeIntervalSince1970: Double(plaintext.exp) - 60) }
  }

  let pushKey: String
  let info: String
  let aad: String
  let encKey: String
  let cases: [Case]
}

private func envelopes() throws -> EnvelopeFixtures {
  try sharedFixture("packages/shared/src/push-envelope.fixtures.json")
}

@Test func sealsWithTheKeyAndWordsTheServerUses() throws {
  let fixtures = try envelopes()
  let derived = PushEnvelope.key(try #require(PushEnvelope.decoded(fixtures.pushKey)))

  #expect(NotificationButtons.server.envelope.info == fixtures.info)
  #expect(NotificationButtons.server.envelope.aad == fixtures.aad)
  #expect(derived.withUnsafeBytes { Data($0) } == PushEnvelope.decoded(fixtures.encKey))
}

@Test(arguments: try envelopes().cases)
private func opensAnAlertTheServerSealed(_ test: EnvelopeFixtures.Case) throws {
  let pushKey = try envelopes().pushKey

  // What APNs delivers: the relay's placeholder, and the sealed text beside it.
  let delivered: [AnyHashable: Any] = ["aps": ["alert": ["title": "Visor"], "mutable-content": 1], "enc": test.enc]

  #expect(try PushEnvelope.open(delivered, pushKey: pushKey, now: test.beforeExpiry) == test.plaintext)
  #expect(throws: PushEnvelope.Failure.noEnvelope) { try PushEnvelope.open(["aps": [:]], pushKey: pushKey) }
}

@Test(arguments: try envelopes().cases)
private func refusesAnAlertThatIsExpiredAlteredOrSealedForAnotherPhone(_ test: EnvelopeFixtures.Case) throws {
  let pushKey = try envelopes().pushKey
  var altered = try #require(PushEnvelope.decoded(test.enc))

  altered[altered.count - 1] ^= 1

  let alteredEnc = altered.base64EncodedString().replacing("+", with: "-").replacing("/", with: "_")
  let otherKey = Data(repeating: 7, count: 32).base64EncodedString()

  #expect(throws: PushEnvelope.Failure.expired) {
    try PushEnvelope.open(test.enc, pushKey: pushKey, now: Date(timeIntervalSince1970: Double(test.plaintext.exp)))
  }
  #expect(throws: (any Error).self) { try PushEnvelope.open(alteredEnc, pushKey: pushKey, now: test.beforeExpiry) }
  #expect(throws: (any Error).self) { try PushEnvelope.open(test.enc, pushKey: otherKey, now: test.beforeExpiry) }
  #expect(throws: PushEnvelope.Failure.badKey) { try PushEnvelope.open(test.enc, pushKey: "short") }
}

@Test(arguments: try envelopes().cases)
private func actsOnlyOnWhatTheNotificationServiceOpened(_ test: EnvelopeFixtures.Case) throws {
  let opened = test.plaintext.userInfo

  #expect(PushAlert(verified: opened, now: test.beforeExpiry) == test.plaintext)
  #expect(PushAlert(verified: opened, now: Date(timeIntervalSince1970: Double(test.plaintext.exp))) == nil)

  var unopened = opened

  unopened[NotificationButtons.server.verifiedKey] = nil
  #expect(PushAlert(verified: unopened, now: test.beforeExpiry) == nil)

  // What APNs delivers when the notification service didn't run: the sealed text beside `aps`.
  let delivered: [AnyHashable: Any] = ["aps": ["alert": ["title": "Visor"]], "enc": test.enc]

  #expect(PushAlert(verified: delivered, now: test.beforeExpiry) == nil)
}

extension StubbedNetworkTests {
  @Test func provesThisPhoneToThePushRelayAndHandsItsCredentialToVisor() async throws {
    StubProtocol.handler = nil
    defer { StubProtocol.handler = nil }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [StubProtocol.self]

    let relay = PushRelay(origin: try #require(URL(string: "https://relay.example")), configuration: configuration)

    StubProtocol.answer = (200, [:], #"{"challenge":"fixture-challenge"}"#)
    #expect(try await relay.challenge() == "fixture-challenge")
    #expect(StubProtocol.seen?.httpMethod == "GET")
    #expect(StubProtocol.seen?.url?.absoluteString == "https://relay.example/push/challenge")

    StubProtocol.answer = (200, [:], #"{"credential":"fixture-credential"}"#)

    let credential = try await relay.register(
      keyId: "fixture-key", attestation: Data([0xfb, 0xff]), challenge: "fixture-challenge", token: "ab12",
      environment: "development")
    let body = try JSONDecoder().decode([String: String].self, from: try #require(StubProtocol.seenBody))

    #expect(credential == "fixture-credential")
    #expect(StubProtocol.seen?.url?.absoluteString == "https://relay.example/push/register")
    #expect(
      body == [
        "keyId": "fixture-key", "attestation": "+/8=", "challenge": "fixture-challenge", "token": "ab12",
        "environment": "development",
      ])

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: configuration)

    StubProtocol.answer = (200, [:], #"{"publicKey":"","devices":[],"apns":true,"relayUrl":"https://relay.example"}"#)
    #expect(try await client.pushRelay() == URL(string: "https://relay.example"))
    StubProtocol.answer = (200, [:], #"{"publicKey":"","devices":[],"apns":false,"relayUrl":null}"#)
    #expect(try await client.pushRelay() == nil)

    StubProtocol.answer = (200, [:], #"{"pushKey":"fixture-push-key"}"#)
    #expect(
      try await client.registerPush("ab12", environment: "development") { renew in
        renew ? "renewed-credential" : credential
      } == "fixture-push-key")
    #expect(
      try JSONDecoder().decode([String: String].self, from: try #require(StubProtocol.seenBody))
        == ["token": "ab12", "environment": "development", "relayCredential": "fixture-credential"])
  }

  @Test func registersAgainWithANewCredentialWhenVisorSaysTheRelayRefusedIt() async throws {
    nonisolated(unsafe) var sent: [String] = []

    StubProtocol.handler = { _ in
      let body = StubProtocol.seenBody.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) }
      let credential = body?["relayCredential"] ?? ""

      sent.append(credential)

      return credential == "kept-credential"
        ? (200, [:], #"{"pushKey":"fixture-push-key","attest":true}"#)
        : (200, [:], #"{"pushKey":"fixture-push-key"}"#)
    }
    defer { StubProtocol.handler = nil }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [StubProtocol.self]

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: configuration)

    let key = try await client.registerPush("ab12", environment: "production") { renew in
      renew ? "renewed-credential" : "kept-credential"
    }

    #expect(key == "fixture-push-key")
    #expect(sent == ["kept-credential", "renewed-credential"])
  }
}
