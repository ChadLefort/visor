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

struct PasswordLength: Decodable, Sendable {
  let min: Int
  let max: Int
}

public enum NewPassword {
  public static func accepts(_ password: String) -> Bool {
    let length = Contract.shared.passwordLength

    return (length.min...length.max).contains(password.utf16.count)
  }

  public static func problem(_ password: String, again: String) -> String? {
    guard !again.isEmpty else { return nil }

    if !accepts(password) { return Sentences.shared.passwordLengthProblem }

    return password.hasPrefix(again) ? nil : Sentences.shared.passwordMismatch
  }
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

extension Sentences {
  public struct NoPassword: Decodable, Sendable {
    public let title: String
    public let about: String
    public let missing: String
  }

  public struct OwnerPassword: Decodable, Sendable {
    public let title: String
    public let about: String
    let username: String

    public func note(for username: String) -> String { self.username.replacing("{username}", with: username) }
  }
}
