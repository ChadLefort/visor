import Foundation
import OSLog
import VisorKit

/// A password sign-in waiting on a second factor before Visor issues a session cookie.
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
  private static let log = Logger(subsystem: "visor", category: "auth")
  private static let passwordAccount = "password"
  private static let usernameAccount = "username"
  private static let trustDeviceAccount = "trust_device"

  private struct StoredTrustDevice: Codable {
    let origin: URL
    let cookie: SessionCookie
  }

  static var saved: (server: Server, cookie: SessionCookie?)? {
    if let old = beforeAppGroup() {
      guard (try? keep(old.server, cookie: old.cookie)) != nil else { return old }

      Keychain.delete(oldCookieAccount)
      UserDefaults.standard.removeObject(forKey: AppPreferences.server)
    }

    // A sign-in from before plain HTTP was turned down off this iPhone signs in again over HTTPS, and
    // the widgets and share extension, which read it too, stop sending its cookie in the clear.
    guard let saved = AppGroup.session?.load(), saved.server.staysPrivate else {
      forget()

      return nil
    }

    return saved
  }

  /// Checks the server, signing in with a password unless it trusts this device already, like the
  /// demo on loopback, and keeps the server and what signs in to it again. Sends any saved
  /// `trust_device` cookie so trusted iPhones skip 2FA and persists any rotated cookie.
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
      Keychain.delete(trustDeviceAccount)

      return .twoFactorRequired(
        PendingTwoFactor(
          server: server, username: username, password: password, pendingCookie: pendingCookie, methods: methods))
    }
  }

  /// Finishes a pending two-factor challenge, saving credentials and the returned `trust_device`
  /// cookie in Keychain when trusted.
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
      Keychain.delete(trustDeviceAccount)
    }

    try keep(pending.server, cookie: cookie)

    return cookie
  }

  /// Redeems an OIDC mobile claim with its PKCE verifier for a session cookie and clears any old
  /// password credentials.
  static func signInWithOidc(server: Server, claim: String, codeVerifier: String) async throws -> SessionCookie {
    let probe = VisorClient(server: server, cookie: nil)
    let cookie = try await probe.redeemMobileAuth(claim: claim, codeVerifier: codeVerifier)

    clearCredentials()
    try keep(server, cookie: cookie)

    return cookie
  }

  static func keep(_ server: Server, cookie: SessionCookie?) throws {
    guard let session = AppGroup.session else { throw VisorError(status: 0, message: "This build has no app group.") }

    try session.save(server: server, cookie: cookie)
  }

  static func username() -> String? {
    Keychain.read(usernameAccount).map { String(decoding: $0, as: UTF8.self) }
  }

  static func password() -> String? {
    Keychain.read(passwordAccount, prompt: "Sign in to Visor again").map { String(decoding: $0, as: UTF8.self) }
  }

  static func trustDeviceCookie(for server: Server) -> SessionCookie? {
    guard
      let data = Keychain.read(trustDeviceAccount),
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
      try Keychain.write(Data(username.utf8), for: usernameAccount, protection: .afterFirstUnlockThisDeviceOnly)
    } catch {
      log.error("Failed to save username in Keychain: \(error.localizedDescription, privacy: .public)")
    }

    // Without a passcode the Keychain won't keep it behind Face ID; signing in still works, and
    // the owner signs in by hand when the session ends.
    do {
      try Keychain.write(Data(password.utf8), for: passwordAccount, protection: .biometry)
    } catch {
      log.warning("Failed to save password in Keychain: \(error.localizedDescription, privacy: .public)")
    }
  }

  private static func clearCredentials() {
    Keychain.delete(passwordAccount)
    Keychain.delete(usernameAccount)
    Keychain.delete(trustDeviceAccount)
  }

  private static func saveTrustDevice(_ cookie: SessionCookie, for server: Server) {
    do {
      let data = try JSONEncoder().encode(StoredTrustDevice(origin: server.origin, cookie: cookie))

      try Keychain.write(data, for: trustDeviceAccount, protection: .afterFirstUnlockThisDeviceOnly)
    } catch {
      log.error("Failed to save trust_device cookie in Keychain: \(error.localizedDescription, privacy: .public)")
    }
  }

  // Builds before the app group kept the sign-in kept the server in the app's defaults and the cookie
  // in its own Keychain item. They move on the first launch that can write the app group.
  private static let oldCookieAccount = "session"

  private static func beforeAppGroup() -> (server: Server, cookie: SessionCookie?)? {
    guard
      let data = UserDefaults.standard.data(forKey: AppPreferences.server),
      let server = try? JSONDecoder().decode(Server.self, from: data)
    else { return nil }

    return (server, Keychain.read(oldCookieAccount).flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) })
  }
}
