import DeviceCheck
import Foundation
import VisorKit

/// Proves to Visor's push relay, with App Attest, that a device token belongs to the real Visor app
/// on a real iPhone. The relay answers a credential for that token and environment, which the
/// phone's Visor sends with every push, so the relay pushes to nothing else.
enum RelayAttest {
  /// Simulators and some older iPhones have no App Attest, so they can't get notifications.
  static var isSupported: Bool { DCAppAttestService.shared.isSupported }

  /// A key not yet attested, kept so a retry after Apple was out of reach uses it again.
  private static let keyAccount = "visor.relay_attest_key"
  private static let credentialAccount = "visor.relay_credential"

  /// The credential a relay gave for one token, which stays good while the token and the relay's
  /// secret do.
  nonisolated private struct Credential: Codable {
    let relay: URL
    let token: String
    let environment: String
    let credential: String
  }

  /// `relay`'s credential for `token`, attesting a new key only when the relay, the token or the
  /// environment changed, since Apple limits how often a phone attests.
  static func credential(from relay: PushRelay, for token: String, environment: String) async throws -> String {
    if let data = Keychain.read(credentialAccount),
      let saved = try? JSONDecoder().decode(Credential.self, from: data),
      saved.relay == relay.origin, saved.token == token, saved.environment == environment
    {
      return saved.credential
    }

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
        Credential(relay: relay.origin, token: token, environment: environment, credential: credential)),
      for: credentialAccount, protection: .afterFirstUnlockThisDeviceOnly)

    return credential
  }

  /// Drops the kept credential once the relay refuses it, as after its secret changed, so the next
  /// `credential` attests again.
  static func forgetCredential() { Keychain.delete(credentialAccount) }

  private static func unattestedKey(_ service: DCAppAttestService) async throws -> String {
    if let saved = Keychain.read(keyAccount).flatMap({ String(data: $0, encoding: .utf8) }) { return saved }

    let keyId = try await service.generateKey()

    try Keychain.write(Data(keyId.utf8), for: keyAccount, protection: .afterFirstUnlockThisDeviceOnly)

    return keyId
  }
}
