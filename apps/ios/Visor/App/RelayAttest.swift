import DeviceCheck
import Foundation
import VisorKit

enum RelayAttest {
  /// Simulators and some older iPhones have no App Attest, so they can't get notifications.
  static var isSupported: Bool { DCAppAttestService.shared.isSupported }

  private static let keyAccount = "visor.relay_attest_key"
  private static let credentialAccount = "visor.relay_credential"

  nonisolated private struct Credential: Codable {
    let relay: URL
    let token: String
    let environment: String
    let credential: String
    let issuedAt: Date
  }

  static func credential(from relay: PushRelay, for token: String, environment: String) async throws -> String {
    let kept = saved.flatMap { saved in
      saved.relay == relay.origin && saved.token == token && saved.environment == environment
        ? (saved.credential, saved.issuedAt) : nil
    }

    return try await PushRelay.credential(kept: kept) {
      try await attest(with: relay, for: token, environment: environment)
    }
  }

  static var issuedAt: Date? { saved?.issuedAt }

  static var renewalDue: Bool { issuedAt.map { PushRelay.renews(issuedAt: $0) } ?? false }

  private static var saved: Credential? {
    Keychain.read(credentialAccount).flatMap { try? JSONDecoder().decode(Credential.self, from: $0) }
  }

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

    let credential = try await relay.register(
      keyId: keyId, attestation: attestation, challenge: challenge, token: token, environment: environment)

    try Keychain.write(
      JSONEncoder().encode(
        Credential(
          relay: relay.origin, token: token, environment: environment, credential: credential, issuedAt: .now)),
      for: credentialAccount, protection: .afterFirstUnlockThisDeviceOnly)

    return credential
  }

  static func forgetCredential() { Keychain.delete(credentialAccount) }

  private static func unattestedKey(_ service: DCAppAttestService) async throws -> String {
    if let saved = Keychain.read(keyAccount).flatMap({ String(data: $0, encoding: .utf8) }) { return saved }

    let keyId = try await service.generateKey()

    try Keychain.write(Data(keyId.utf8), for: keyAccount, protection: .afterFirstUnlockThisDeviceOnly)

    return keyId
  }
}
