import CryptoKit
import Foundation

/// The push relay this phone's Visor sends through, which the phone proves itself to with App Attest
/// before its Visor may push to it. The relay answers a credential bound to the device token and APNs
/// environment, which the phone hands its Visor with the token, and which the relay checks on every
/// push.
public struct PushRelay: Sendable {
  public let origin: URL
  private let client: VisorClient
  private var paths: NotificationButtons.Relay { NotificationButtons.server.relay }

  public init(origin: URL, configuration: URLSessionConfiguration = .default) {
    self.origin = origin
    client = VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  public func challenge() async throws -> String {
    nonisolated struct Answer: Decodable { let challenge: String }

    return try await client.get(paths.challengePath, as: Answer.self).challenge
  }

  public static func renews(issuedAt: Date, now: Date = .now) -> Bool {
    now.timeIntervalSince(issuedAt) >= TimeInterval(NotificationButtons.server.relay.renewAfterS)
  }

  public static func renewal(after issuedAt: Date, now: Date = .now) -> Date {
    let due = issuedAt.addingTimeInterval(TimeInterval(NotificationButtons.server.relay.renewAfterS))

    return due > now ? due : now.addingTimeInterval(24 * 60 * 60)
  }

  public static func credential(
    kept: (credential: String, issuedAt: Date)?, now: Date = .now, attest: @Sendable () async throws -> String
  ) async throws -> String {
    guard let kept else { return try await attest() }

    guard renews(issuedAt: kept.issuedAt, now: now) else { return kept.credential }

    return (try? await attest()) ?? kept.credential
  }

  public static func clientDataHash(challenge: String, token: String, environment: String) -> Data {
    Data(SHA256.hash(data: Data((challenge + token + environment).utf8)))
  }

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
