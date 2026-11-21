import Foundation
import Security

/// The sign-in the app hands its share extension, which runs without the app: the server in the app
/// group's defaults, and the session cookie in the Keychain under the app group, which both targets
/// can read. The password that renews a session stays the app's own.
public struct SharedSession: Sendable {
  /// The app group, `group.<bundle id>`, which also names the Keychain group the cookie is kept in.
  public let group: String

  private static let serverKey = "sharedServer"
  private static let service = "visor.shared"
  private static let account = "session"

  public init(group: String) {
    self.group = group
  }

  /// Keeps what signs in to the app's own Visor. A server that trusts this device, like the demo on
  /// loopback, has no cookie.
  public func save(server: Server, cookie: SessionCookie?) {
    defaults?.set(try? JSONEncoder().encode(server), forKey: Self.serverKey)
    deleteCookie()

    guard let cookie, let data = try? JSONEncoder().encode(cookie) else { return }

    SecItemAdd(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        kSecValueData as String: data,
      ] as CFDictionary, nil)
  }

  /// The server and its cookie, or nil when the app hasn't signed in.
  public func load() -> (server: Server, cookie: SessionCookie?)? {
    guard
      let data = defaults?.data(forKey: Self.serverKey),
      let server = try? JSONDecoder().decode(Server.self, from: data)
    else { return nil }

    var result: AnyObject?
    let status = SecItemCopyMatching(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
        kSecReturnData as String: true,
      ] as CFDictionary, &result)
    let cookie =
      status == errSecSuccess
      ? (result as? Data).flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) } : nil

    return (server, cookie)
  }

  public func clear() {
    defaults?.removeObject(forKey: Self.serverKey)
    deleteCookie()
  }

  private var defaults: UserDefaults? { UserDefaults(suiteName: group) }

  private func deleteCookie() {
    SecItemDelete(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
      ] as CFDictionary)
  }
}
