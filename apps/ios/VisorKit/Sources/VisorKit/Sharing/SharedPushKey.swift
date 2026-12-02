import CryptoKit
import Foundation
import Security

/// The key this phone's own Visor seals its alerts with, which the app gets when it registers for
/// notifications. It's kept in the Keychain under the app group, after first unlock and on this
/// device only, so the notification service can open alerts while the app isn't running.
public struct SharedPushKey: Sendable {
  public let group: String
  private let account: String

  private static let service = "visor.shared"

  public init(group: String) {
    self.group = group
    account = "push_key"
  }

  private init(group: String, account: String) {
    self.group = group
    self.account = account
  }

  public static func runKey(group: String) -> SharedPushKey { SharedPushKey(group: group, account: "run_key") }

  public func loadOrMake() -> String? {
    if let saved = load() { return saved }

    let made = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }.base64EncodedString()
      .replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")

    return (try? save(made)) == nil ? nil : made
  }

  public func save(_ key: String) throws {
    clear()

    let status = SecItemAdd(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Self.service,
        kSecAttrAccount as String: account,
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
        kSecAttrAccount as String: account,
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
        kSecAttrAccount as String: account,
        kSecAttrAccessGroup as String: group,
      ] as CFDictionary)
  }
}
