import DeviceCheck
import Foundation
import VisorKit

enum RelayAttest {
  /// Simulators and some older iPhones have no App Attest, so they can't get notifications.
  static var isSupported: Bool { DCAppAttestService.shared.isSupported }

  private static let keyAccount = "visor.relay_attest_key"
  private static let credentialAccount = "visor.relay_credential"

  private static let credentials = RelayCredentials(
    read: { Keychain.read(credentialAccount) },
    write: { try Keychain.write($0, for: credentialAccount, protection: .afterFirstUnlockThisDeviceOnly) })

  static func credential(
    from relay: PushRelay, for token: String, environment: String, renew: Bool
  ) async throws -> String {
    try await credentials.credential(relay: relay.origin, token: token, environment: environment, renew: renew) {
      try await attest(with: relay, for: token, environment: environment)
    }
  }

  static var issuedAt: Date? { credentials.kept?.issuedAt }

  static var renewalDue: Bool { credentials.renewalDue() }

  private static func attest(with relay: PushRelay, for token: String, environment: String) async throws -> String {
    let service = DCAppAttestService.shared
    let keyId = try await unattestedKey(service)
    let challenge = try await relay.challenge()
    let attestation: Data

    do {
      attestation = try await service.attestKey(
        keyId, clientDataHash: PushRelay.clientDataHash(challenge: challenge, token: token, environment: environment))
    } catch {
      // Apple asks for another try with the same key only when its service was out of reach.
      if (error as? DCError)?.code != .serverUnavailable { Keychain.delete(keyAccount) }

      throw error
    }

    // A key is attested only once, so this one is spent whatever the relay answers.
    Keychain.delete(keyAccount)

    return try await relay.register(
      keyId: keyId, attestation: attestation, challenge: challenge, token: token, environment: environment)
  }

  private static func unattestedKey(_ service: DCAppAttestService) async throws -> String {
    if let saved = Keychain.read(keyAccount).flatMap({ String(data: $0, encoding: .utf8) }) { return saved }

    let keyId = try await service.generateKey()

    try Keychain.write(Data(keyId.utf8), for: keyAccount, protection: .afterFirstUnlockThisDeviceOnly)

    return keyId
  }
}
