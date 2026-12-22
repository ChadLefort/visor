import Foundation
import OSLog
import VisorKit

struct PendingTwoFactor: Sendable, Equatable {
  let server: Server
  let username: String
  let password: String
  let pendingCookie: SessionCookie
  let methods: [TwoFactorMethod]

  var supportsTotp: Bool { methods.contains(.totp) }
  var supportsBackupCode: Bool { methods.contains(.backupCode) }
}

enum SavedSignIn: Sendable {
  case signedIn(SessionCookie?)
  case twoFactorRequired(PendingTwoFactor)
}

enum SavedSession {
  private static let log = Log.auth
  private static let passwordItem = KeychainItem.app("password")
  private static let usernameItem = KeychainItem.app("username")
  private static let trustDeviceItem = KeychainItem.app("trust_device")

  private struct StoredTrustDevice: Codable {
    let origin: URL
    let cookie: SessionCookie
  }

  static var saved: (server: Server, cookie: SessionCookie?)? {
    guard let saved = AppGroup.session?.load() else { return nil }

    guard saved.server.staysPrivate else {
      forget()

      return nil
    }

    return saved
  }

  static func signIn(server: Server, username: String, password: String) async throws -> SavedSignIn {
    let probe = VisorClient(server: server, cookie: nil)
    let state = try await probe.session()

    if state.authenticated {
      // Another server's password or trust token mustn't sign in here later.
      clearCredentials()
      try keep(server, cookie: nil)

      return .signedIn(nil)
    }

    let result = try await probe.signIn(
      username: username, password: password, trustDeviceCookie: trustDeviceCookie(for: server))

    switch result {
    case .signedIn(let cookie, let trustDevice):
      saveCredentials(username: username, password: password)
      if let trustDevice { saveTrustDevice(trustDevice, for: server) }
      try keep(server, cookie: cookie)

      return .signedIn(cookie)
    case .twoFactorRequired(let pendingCookie, let methods):
      trustDeviceItem.delete()

      return .twoFactorRequired(
        PendingTwoFactor(
          server: server, username: username, password: password, pendingCookie: pendingCookie, methods: methods))
    }
  }

  static func completeTwoFactor(
    _ pending: PendingTwoFactor, code: String, isBackupCode: Bool, trustDevice: Bool
  ) async throws -> SessionCookie {
    let probe = VisorClient(server: pending.server, cookie: nil)
    let (cookie, trustCookie) = try await probe.verifyTwoFactor(
      code: code, isBackupCode: isBackupCode, trustDevice: trustDevice, pendingCookie: pending.pendingCookie)

    saveCredentials(username: pending.username, password: pending.password)

    if let trustCookie {
      saveTrustDevice(trustCookie, for: pending.server)
    } else if !trustDevice {
      trustDeviceItem.delete()
    }

    try keep(pending.server, cookie: cookie)

    return cookie
  }

  static func signInWithClaim(server: Server, claim: String, codeVerifier: String) async throws -> SessionCookie {
    let probe = VisorClient(server: server, cookie: nil)
    let cookie = try await probe.redeemMobileAuth(claim: claim, codeVerifier: codeVerifier)

    clearCredentials()
    try keep(server, cookie: cookie)

    return cookie
  }

  #if os(macOS)
    static func signInLocally(server: Server, claim: String) async throws -> SessionCookie {
      let probe = VisorClient(server: server, cookie: nil)
      let cookie = try await probe.redeemLocalLaunch(claim: claim)

      clearCredentials()
      try keep(server, cookie: cookie)

      return cookie
    }
  #endif

  nonisolated static func keep(_ server: Server, cookie: SessionCookie?) throws {
    guard let session = AppGroup.session else { throw VisorError(status: 0, message: "This build has no app group.") }

    try session.save(server: server, cookie: cookie)
  }

  static func username() -> String? {
    usernameItem.read().map { String(decoding: $0, as: UTF8.self) }
  }

  static func password() -> String? {
    passwordItem.read(prompt: "Sign in to Visor again").map { String(decoding: $0, as: UTF8.self) }
  }

  static func trustDeviceCookie(for server: Server) -> SessionCookie? {
    guard
      let data = trustDeviceItem.read(),
      let stored = try? JSONDecoder().decode(StoredTrustDevice.self, from: data),
      stored.origin == server.origin
    else { return nil }

    return stored.cookie
  }

  static func forget() {
    clearCredentials()
    AppGroup.session?.clear()
  }

  private static func saveCredentials(username: String, password: String) {
    do {
      try usernameItem.write(Data(username.utf8), protection: .afterFirstUnlockThisDeviceOnly)
    } catch {
      log.error("Failed to save username in Keychain: \(error.localizedDescription, privacy: .public)")
    }

    // Without a passcode the Keychain won't keep it behind Face ID; signing in still works, and
    // the owner signs in by hand when the session ends.
    do {
      try passwordItem.write(Data(password.utf8), protection: .biometry)
    } catch {
      log.warning("Failed to save password in Keychain: \(error.localizedDescription, privacy: .public)")
    }
  }

  private static func clearCredentials() {
    passwordItem.delete()
    usernameItem.delete()
    trustDeviceItem.delete()
  }

  private static func saveTrustDevice(_ cookie: SessionCookie, for server: Server) {
    do {
      let data = try JSONEncoder().encode(StoredTrustDevice(origin: server.origin, cookie: cookie))

      try trustDeviceItem.write(data, protection: .afterFirstUnlockThisDeviceOnly)
    } catch {
      log.error("Failed to save trust_device cookie in Keychain: \(error.localizedDescription, privacy: .public)")
    }
  }
}
