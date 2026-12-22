import Foundation

public struct AuthenticationDetails: Decodable, Sendable, Hashable {
  public let passwordConfigured: Bool
  public let localTrust: String
  public let authSource: String?
  public let twoFactorEnabled: Bool?
  public let passkeyCount: Int?
  public let passkeysAvailable: Bool?
  public let oidc: SingleSignOnStatus?

  public var localTrustOn: Bool { localTrust == "enabled" }

  public var canSetPassword: Bool { !passwordConfigured && localTrustOn && authSource == "trusted-local" }

  public var canChangePassword: Bool { passwordConfigured && authSource != nil }

  public var canRevokeLocalTrust: Bool { localTrustOn && authSource != nil }
}

public struct SingleSignOnStatus: Decodable, Sendable, Hashable {
  public let configured: Bool
  public let enabled: Bool
  public let linked: Bool
  public let displayName: String
  public let issuerUrl: String
  public let boundEmail: String?
  public let boundAt: Double?
}

public struct PasskeySummary: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String?
  public let deviceType: String
  public let backedUp: Bool
  public let createdAt: Double?
}

extension VisorClient {
  private var auth: AuthEndpoints { Contract.shared.authEndpoints }

  public func authenticationDetails() async throws -> AuthenticationDetails { try await get(auth.metadata) }

  public func setPassword(_ password: String) async throws {
    try await send(auth.password, ["password": password])
  }

  public func changePassword(current: String, new: String) async throws {
    try await send(auth.passwordChange, ["currentPassword": current, "newPassword": new])
  }

  public func revokeLocalTrust() async throws { try await send(auth.localTrustRevoke) }

  public func newBackupCodes(password: String) async throws -> [String] {
    nonisolated struct Answer: Decodable { let backupCodes: [String] }

    return try await post(auth.twoFactorBackupCodes, ["password": password], as: Answer.self).backupCodes
  }

  public func passkeys() async throws -> [PasskeySummary] {
    nonisolated struct Answer: Decodable { let passkeys: [PasskeySummary] }

    return try await get(auth.passkeyList, as: Answer.self).passkeys
  }

  public func renamePasskey(_ id: String, to name: String) async throws {
    try await data(
      for: request(passkeyPath(id), method: "PATCH", body: try Self.encoder.encode(["name": name])))
  }

  public func removePasskey(_ id: String) async throws {
    try await data(for: request(passkeyPath(id), method: "DELETE"))
  }

  public func unlinkSingleSignOn() async throws -> SingleSignOnStatus { try await post(auth.oidcUnlink) }

  private func passkeyPath(_ id: String) -> String {
    "\(auth.passkey)/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? id)"
  }
}
