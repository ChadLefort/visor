import Foundation
import Security

/// The key this phone's own Visor seals its alerts with, which the app gets when it registers for
/// notifications. It's kept in the Keychain under the app group, after first unlock and on this
/// device only, so the notification service can open alerts while the app isn't running.
public struct SharedPushKey: Sendable {
  /// The app group, `group.<bundle id>`, which also names the Keychain group the key is kept in.
  public let group: String

  private static let service = "visor.shared"
  private static let account = "push_key"

  public init(group: String) {
    self.group = group
  }

  public func save(_ key: String) throws {
    clear()

    let status = SecItemAdd(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        kSecValueData as String: Data(key.utf8),
      ] as CFDictionary, nil)

    guard status == errSecSuccess else { throw KeychainRefused(status: status) }
  }

  public func load() -> String? {
    var result: AnyObject?
    let status = SecItemCopyMatching(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
        kSecReturnData as String: true,
      ] as CFDictionary, &result)

    return status == errSecSuccess ? (result as? Data).flatMap { String(data: $0, encoding: .utf8) } : nil
  }

  public func clear() {
    SecItemDelete(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: Self.account,
        kSecAttrAccessGroup as String: group,
      ] as CFDictionary)
  }
}
