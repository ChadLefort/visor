import Foundation

@MainActor
public struct RelayCredentials {
  public struct Kept: Codable, Equatable, Sendable {
    public let relay: URL
    public let token: String
    public let environment: String
    public let credential: String
    public let issuedAt: Date
  }

  private let read: () -> Data?
  private let write: (Data) throws -> Void

  public init(read: @escaping () -> Data?, write: @escaping (Data) throws -> Void) {
    self.read = read
    self.write = write
  }

  public var kept: Kept? { read().flatMap { try? JSONDecoder().decode(Kept.self, from: $0) } }

  public func renewalDue(now: Date = .now) -> Bool {
    kept.map { PushRelay.renews(issuedAt: $0.issuedAt, now: now) } ?? true
  }

  // oxlint-disable-next-line visor/comments
  /// The credential to hand Visor for `token`: the kept one until it's due, then a new one from
  /// `attest`, or the kept one still when that fails. `renew`, after the relay refused the kept one,
  /// asks for a new one outright, and leaves the kept one due should that fail.
  public func credential(
    relay: URL, token: String, environment: String, renew: Bool, now: Date = .now,
    attest: () async throws -> String
  ) async throws -> String {
    guard let match = kept, match.relay == relay, match.token == token, match.environment == environment else {
      return try await fresh(relay, token, environment, now, attest)
    }

    if renew {
      try? write(
        JSONEncoder().encode(
          Kept(
            relay: relay, token: token, environment: environment, credential: match.credential,
            issuedAt: .distantPast)))

      return try await fresh(relay, token, environment, now, attest)
    }

    guard PushRelay.renews(issuedAt: match.issuedAt, now: now) else { return match.credential }

    return (try? await fresh(relay, token, environment, now, attest)) ?? match.credential
  }

  private func fresh(
    _ relay: URL, _ token: String, _ environment: String, _ now: Date, _ attest: () async throws -> String
  ) async throws -> String {
    let credential = try await attest()

    try write(
      JSONEncoder().encode(
        Kept(relay: relay, token: token, environment: environment, credential: credential, issuedAt: now)))

    return credential
  }
}
