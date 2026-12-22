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

  struct RunMacCase: Decodable, Sendable, CustomTestStringConvertible {
    let run: RunsActivity.Run
    let mac: String

    var testDescription: String { run.title }
  }

  struct RunMacs: Decodable {
    let info: String
    let bytes: Int
    let cases: [RunMacCase]
  }

  let pushKey: String
  let info: String
  let aad: String
  let encKey: String
  let cases: [Case]
  let runMac: RunMacs
}

private func envelopes() throws -> EnvelopeFixtures {
  try sharedFixture("packages/shared/src/notifications/push-envelope.fixtures.json")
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

  let delivered: [AnyHashable: Any] = ["aps": ["alert": ["title": "Visor"]], "enc": test.enc]

  #expect(PushAlert(verified: delivered, now: test.beforeExpiry) == nil)
}

@Test(arguments: try envelopes().runMac.cases)
private func actsOnALiveActivityRunOnlyAsTheServerSignedIt(_ test: EnvelopeFixtures.RunMacCase) throws {
  let fixtures = try envelopes()
  let pushKey = fixtures.pushKey
  let signed = RunsActivity(runs: [test.run], running: 1, needs: 0, detail: "").signed(with: pushKey)
  let claim = try #require(signed.runs.first?.claim)
  let otherKey = Data(repeating: 7, count: 32).base64EncodedString()

  #expect(NotificationButtons.server.runMac.info == fixtures.runMac.info)
  #expect(NotificationButtons.server.runMac.bytes == fixtures.runMac.bytes)
  #expect(claim.mac == test.mac)
  #expect(claim.holds(under: [otherKey, pushKey]))
  #expect(!claim.holds(under: [otherKey]))
  #expect(!claim.holds(under: []))

  let retitled = RunClaim(
    key: claim.key, stageId: claim.stageId, stage: claim.stage, title: "Something harmless", instance: claim.instance,
    mac: claim.mac)
  let elsewhere = RunClaim(
    key: "OTHER-1", stageId: claim.stageId, stage: claim.stage, title: claim.title, instance: claim.instance,
    mac: claim.mac)
  let moved = RunClaim(
    key: claim.key, stageId: claim.stageId, stage: claim.stage, title: claim.title,
    instance: .init(url: "https://elsewhere.example.test", name: "M3"), mac: claim.mac)

  #expect(!retitled.holds(under: [pushKey]))
  #expect(!elsewhere.holds(under: [pushKey]))
  let restaged = RunClaim(
    key: claim.key, stageId: claim.stageId, stage: "Something else", title: claim.title, instance: claim.instance,
    mac: claim.mac)

  #expect(!moved.holds(under: [pushKey]))
  #expect(!restaged.holds(under: [pushKey]))
  #expect(test.run.claim == nil)
}

@Test func anEndedActivityKeepsTheMACsItsPushedRunsCameWith() throws {
  let pushKey = try envelopes().pushKey
  let genuine = RunsActivity.Run(
    key: "PROJ-7", title: "Add phone pushes", stage: "Implement", stageId: "implement", stageIndex: 1, stageCount: 3,
    status: .approval, startedAt: 1_795_000_000)
  var forged = genuine

  forged.key = "PROJ-8"
  forged.title = "Something harmless"
  forged.mac = String(repeating: "A", count: 22)

  let previous = RunsActivity(
    runs: [RunsActivity(runs: [genuine], running: 0, needs: 1, detail: "").signed(with: pushKey).runs[0], forged],
    running: 0, needs: 2, detail: "")

  guard
    case .end(let ended) = RunsActivity.next(
      [], linked: [], agents: [], previous: previous, now: .now, signingWith: pushKey)
  else {
    Issue.record("Nothing running here should end the activity")

    return
  }

  #expect(ended.runs.map(\.mac) == previous.runs.map(\.mac))
  #expect(ended.runs[0].claim?.holds(under: [pushKey]) == true)
  #expect(ended.runs[1].claim?.holds(under: [pushKey]) == false)
}

@Test func signsOnlyTheRunsTheAppBuiltFromItsOwnVisor() throws {
  let pushKey = try envelopes().pushKey
  let running = try demoTicket(["status": "running"])

  guard
    case .show(let shown) = RunsActivity.next(
      [running], linked: [], agents: [], previous: nil, now: .now, signingWith: pushKey)
  else {
    Issue.record("A running ticket should show")

    return
  }

  #expect(shown.runs.allSatisfy { $0.claim?.holds(under: [pushKey]) == true })

  guard
    case .show(let unsigned) = RunsActivity.next(
      [running], linked: [], agents: [], previous: nil, now: .now, signingWith: nil)
  else {
    Issue.record("A running ticket should show")

    return
  }

  #expect(unsigned.runs.allSatisfy { $0.claim == nil })
}

@Test func actsOnARunClaimOnlyWhenItsMACHolds() throws {
  let pushKey = try envelopes().pushKey
  let run = RunsActivity(
    runs: [
      RunsActivity.Run(
        key: "PROJ-7", title: "Add phone pushes", stage: "Implement", stageId: "implement", stageIndex: 1,
        stageCount: 3, status: .approval, startedAt: 1_795_000_000)
    ], running: 0, needs: 1, detail: ""
  ).signed(with: pushKey).runs[0]
  let claim = try #require(run.claim)
  let forged = RunClaim(
    key: "PROJ-8", stageId: claim.stageId, stage: claim.stage, title: claim.title, instance: nil, mac: claim.mac)

  #expect(try claim.verified(under: [pushKey]) == claim)
  #expect(throws: UnsignedRun.self) { try forged.verified(under: [pushKey]) }
  #expect(throws: UnsignedRun.self) { try claim.verified(under: []) }
}

@MainActor
@Test func keepsARelayCredentialUntilItIsDueAndWhenRenewingFails() async throws {
  struct Refused: Error {}

  let relay = try #require(URL(string: "https://relay.example"))
  let issued = Date(timeIntervalSince1970: 1_795_000_000)
  let due = issued.addingTimeInterval(TimeInterval(NotificationButtons.server.relay.renewAfterS))
  var stored: Data?
  var attested = 0
  let credentials = RelayCredentials(read: { stored }, write: { stored = $0 })

  func ask(_ now: Date, renew: Bool = false, token: String = "ab12", fails: Bool = false) async throws -> String {
    try await credentials.credential(relay: relay, token: token, environment: "production", renew: renew, now: now) {
      attested += 1

      if fails { throw Refused() }

      return "made-\(attested)"
    }
  }

  #expect(credentials.renewalDue(now: issued))
  #expect(try await ask(issued) == "made-1")
  #expect(!credentials.renewalDue(now: issued))
  #expect(try await ask(issued) == "made-1")
  #expect(attested == 1)

  #expect(try await ask(due, fails: true) == "made-1")
  #expect(credentials.renewalDue(now: due))

  await #expect(throws: Refused.self) { try await ask(issued, renew: true, fails: true) }
  #expect(credentials.kept?.credential == "made-1")
  #expect(credentials.renewalDue(now: issued))

  #expect(try await ask(issued, renew: true) == "made-4")
  #expect(!credentials.renewalDue(now: issued))
  #expect(try await ask(issued, token: "cd34") == "made-5")
  #expect(credentials.kept?.token == "cd34")
}

@Test func wakesToRenewWhenItIsDueOrADayOnOnceThatIsPast() {
  let issued = Date(timeIntervalSince1970: 1_795_000_000)
  let renewAfter = TimeInterval(NotificationButtons.server.relay.renewAfterS)
  let late = issued.addingTimeInterval(renewAfter + 60)

  #expect(PushRelay.renewal(after: issued, now: issued) == issued.addingTimeInterval(renewAfter))
  #expect(PushRelay.renewal(after: issued, now: late) == late.addingTimeInterval(24 * 60 * 60))
}

@Test func renewsARelayCredentialOnceItIsAWeekOld() {
  let issued = Date(timeIntervalSince1970: 1_795_000_000)
  let renewAfter = TimeInterval(NotificationButtons.server.relay.renewAfterS)

  #expect(renewAfter == 7 * 24 * 60 * 60)
  #expect(!PushRelay.renews(issuedAt: issued, now: issued))
  #expect(!PushRelay.renews(issuedAt: issued, now: issued.addingTimeInterval(renewAfter - 1)))
  #expect(PushRelay.renews(issuedAt: issued, now: issued.addingTimeInterval(renewAfter)))
}

extension StubbedNetworkTests {
  @Test func provesThisPhoneToThePushRelayAndHandsItsCredentialToVisor() async throws {
    StubProtocol.handler = nil
    defer { StubProtocol.handler = nil }

    let configuration = stubConfiguration()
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

    StubProtocol.answer = (200, [:], #"{"pushKey":"fixture-push-key","device":"fixture-device"}"#)
    #expect(
      try await client.registerPush("ab12", environment: "development") { renew in
        renew ? "renewed-credential" : credential
      }.pushKey == "fixture-push-key")
    #expect(
      try JSONDecoder().decode([String: String].self, from: try #require(StubProtocol.seenBody))
        == ["token": "ab12", "environment": "development", "relayCredential": "fixture-credential"])
  }

  @MainActor
  @Test func registersTheKeptCredentialWhenRenewingItFails() async throws {
    struct Refused: Error {}

    StubProtocol.handler = nil
    defer { StubProtocol.handler = nil }

    let relay = try #require(URL(string: "https://relay.example"))
    let issued = Date(timeIntervalSince1970: 1_795_000_000)
    let due = issued.addingTimeInterval(TimeInterval(NotificationButtons.server.relay.renewAfterS))
    var stored: Data?
    let credentials = RelayCredentials(read: { stored }, write: { stored = $0 })
    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: stubConfiguration())

    _ = try await credentials.credential(
      relay: relay, token: "ab12", environment: "production", renew: false, now: issued
    ) { "kept-credential" }

    StubProtocol.answer = (200, [:], #"{"pushKey":"fixture-push-key","device":"fixture-device"}"#)

    for (attest, sent) in [
      ({ throw Refused() } as @Sendable () async throws -> String, "kept-credential"),
      ({ "renewed-credential" } as @Sendable () async throws -> String, "renewed-credential"),
    ] {
      _ = try await client.registerPush("ab12", environment: "production") { renew in
        try await credentials.credential(
          relay: relay, token: "ab12", environment: "production", renew: renew, now: due, attest: attest)
      }

      let body = try JSONDecoder().decode([String: String].self, from: try #require(StubProtocol.seenBody))

      #expect(body["relayCredential"] == sent)
    }
  }

  @Test func registersAgainWithANewCredentialWhenVisorSaysTheRelayRefusedIt() async throws {
    nonisolated(unsafe) var sent: [String] = []

    StubProtocol.handler = { _ in
      let body = StubProtocol.seenBody.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) }
      let credential = body?["relayCredential"] ?? ""

      sent.append(credential)

      return credential == "kept-credential"
        ? (200, [:], #"{"pushKey":"fixture-push-key","device":"fixture-device","attest":true}"#)
        : (200, [:], #"{"pushKey":"fixture-push-key","device":"fixture-device"}"#)
    }
    defer { StubProtocol.handler = nil }

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: stubConfiguration())

    let registered = try await client.registerPush("ab12", environment: "production") { renew in
      renew ? "renewed-credential" : "kept-credential"
    }

    #expect(registered.pushKey == "fixture-push-key")
    #expect(registered.device == "fixture-device")
    #expect(sent == ["kept-credential", "renewed-credential"])
  }
}
