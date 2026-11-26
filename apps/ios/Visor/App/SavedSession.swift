import Foundation
import Security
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
  private static let keychainService = "visor"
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

    return AppGroup.session?.load()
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
      deleteDeviceItem(trustDeviceAccount)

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
      deleteDeviceItem(trustDeviceAccount)
    }

    try keep(pending.server, cookie: cookie)

    return cookie
  }

  /// Redeems an OIDC mobile claim for a session cookie and clears any old password credentials.
  static func signInWithOidc(server: Server, claim: String) async throws -> SessionCookie {
    let probe = VisorClient(server: server, cookie: nil)
    let cookie = try await probe.redeemMobileClaim(claim)

    clearCredentials()
    try keep(server, cookie: cookie)

    return cookie
  }

  static func keep(_ server: Server, cookie: SessionCookie?) throws {
    guard let session = AppGroup.session else { throw VisorError(status: 0, message: "This build has no app group.") }

    try session.save(server: server, cookie: cookie)
  }

  static func username() -> String? {
    readDeviceItem(usernameAccount).map { String(decoding: $0, as: UTF8.self) }
  }

  static func password() -> String? {
    Keychain.read(passwordAccount, prompt: "Sign in to Visor again").map { String(decoding: $0, as: UTF8.self) }
  }

  static func trustDeviceCookie(for server: Server) -> SessionCookie? {
    guard
      let data = readDeviceItem(trustDeviceAccount),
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
    writeDeviceItem(Data(username.utf8), for: usernameAccount)
    // Without a passcode the Keychain won't keep it behind Face ID; signing in still works, and
    // the owner signs in by hand when the session ends.
    try? Keychain.write(Data(password.utf8), for: passwordAccount)
  }

  private static func clearCredentials() {
    Keychain.delete(passwordAccount)
    deleteDeviceItem(usernameAccount)
    deleteDeviceItem(trustDeviceAccount)
  }

  private static func saveTrustDevice(_ cookie: SessionCookie, for server: Server) {
    guard let data = try? JSONEncoder().encode(StoredTrustDevice(origin: server.origin, cookie: cookie)) else {
      return
    }

    writeDeviceItem(data, for: trustDeviceAccount)
  }

  // Device-only Keychain items without biometric prompts, so reading a trust_device cookie during
  // sign-in or 30-day renewal never asks for a second Face ID confirmation.
  private static func readDeviceItem(_ account: String) -> Data? {
    var result: AnyObject?
    let status = SecItemCopyMatching(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: keychainService,
        kSecAttrAccount as String: account,
        kSecReturnData as String: true,
      ] as CFDictionary, &result)

    return status == errSecSuccess ? result as? Data : nil
  }

  private static func writeDeviceItem(_ data: Data, for account: String) {
    deleteDeviceItem(account)
    SecItemAdd(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: keychainService,
        kSecAttrAccount as String: account,
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        kSecValueData as String: data,
      ] as CFDictionary, nil)
  }

  private static func deleteDeviceItem(_ account: String) {
    SecItemDelete(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: keychainService,
        kSecAttrAccount as String: account,
      ] as CFDictionary)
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
