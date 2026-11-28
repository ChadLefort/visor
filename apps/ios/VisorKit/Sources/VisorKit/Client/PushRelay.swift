import CryptoKit
import Foundation

/// The push relay this phone's Visor sends through, which the phone proves itself to with App Attest
/// before its Visor may push to it. The relay answers a credential bound to the device token and APNs
/// environment, which the phone hands its Visor with the token, and which the relay checks on every
/// push.
public struct PushRelay: Sendable {
  /// The relay's origin, which the phone's Visor names.
  public let origin: URL
  private let client: VisorClient
  private var paths: NotificationButtons.Relay { NotificationButtons.server.relay }

  public init(origin: URL, configuration: URLSessionConfiguration = .default) {
    self.origin = origin
    client = VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  /// A challenge the relay made, which it takes back for a few minutes.
  public func challenge() async throws -> String {
    nonisolated struct Answer: Decodable { let challenge: String }

    return try await client.get(paths.challengePath, as: Answer.self).challenge
  }

  /// What App Attest signs: the UTF-8 of the challenge, the token and the environment joined, each as
  /// the register body sends it.
  public static func clientDataHash(challenge: String, token: String, environment: String) -> Data {
    Data(SHA256.hash(data: Data((challenge + token + environment).utf8)))
  }

  /// Hands the relay the key's attestation for `token`, and answers the relay's credential.
  public func register(
    keyId: String, attestation: Data, challenge: String, token: String, environment: String
  ) async throws -> String {
    nonisolated struct Answer: Decodable { let credential: String }

    let body = [
      "keyId": keyId, "attestation": attestation.base64EncodedString(), "challenge": challenge, "token": token,
      "environment": environment,
    ]

    return try await client.post(paths.registerPath, body, as: Answer.self).credential
  }
}
